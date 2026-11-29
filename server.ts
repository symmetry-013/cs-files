import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { GameManager } from './src/server/gameManager.ts';
import type { ServerRoom } from './src/server/gameManager.ts';
import type { RoomSettings } from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use(express.json());

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
    pingInterval: 20000,
    pingTimeout: 25000,
  });

  const broadcastRoom = (room: ServerRoom) => {
    for (const player of room.players) {
      if (player.socketId && player.connected) {
        io.to(player.socketId).emit(
          'state:update',
          gameManager.getClientState(room, player.token)
        );
      }
    }
  };

  const emitRoomSound = (
    roomId: string,
    sound:
      | 'bullet'
      | 'solve_right'
      | 'solve_wrong'
      | 'verdict_yes'
      | 'verdict_no'
      | 'gunshot'
      | 'siren'
      | 'heartbeat'
      | 'phase'
      | 'chat'
      | 'victory'
      | 'defeat'
  ) => {
    io.to(roomId).emit('sfx:play', { sound });
  };

  const gameManager = new GameManager(broadcastRoom, emitRoomSound);

  // Health endpoint for Render.com Web Service checks
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'cs-files-multiplayer',
      timestamp: Date.now(),
    });
  });

  io.on('connection', (socket) => {
    socket.on(
      'room:create',
      (
        payload: { nickname: string; playerToken?: string },
        ack?: (res: Record<string, unknown>) => void
      ) => {
        const result = gameManager.createRoom(
          socket.id,
          payload?.nickname ?? '',
          payload?.playerToken
        );
        if (result.error || !result.room || !result.player) {
          ack?.({ ok: false, error: result.error ?? 'ไม่สามารถสร้างห้องได้' });
          return;
        }
        socket.join(result.room.roomId);
        const state = gameManager.getClientState(
          result.room,
          result.player.token
        );
        ack?.({
          ok: true,
          roomId: result.room.roomId,
          playerToken: result.player.token,
          nickname: result.player.nickname,
          state,
        });
        broadcastRoom(result.room);
      }
    );

    socket.on(
      'room:join',
      (
        payload: { roomId: string; nickname: string; playerToken?: string },
        ack?: (res: Record<string, unknown>) => void
      ) => {
        const result = gameManager.joinOrRejoinRoom(
          socket.id,
          payload?.roomId ?? '',
          payload?.nickname ?? '',
          payload?.playerToken
        );
        if (result.error || !result.room || !result.player) {
          ack?.({ ok: false, error: result.error ?? 'ไม่สามารถเข้าห้องได้' });
          return;
        }
        socket.join(result.room.roomId);
        const state = gameManager.getClientState(
          result.room,
          result.player.token
        );
        ack?.({
          ok: true,
          roomId: result.room.roomId,
          playerToken: result.player.token,
          nickname: result.player.nickname,
          reconnected: Boolean(result.reconnected),
          state,
        });
        broadcastRoom(result.room);
      }
    );

    socket.on('room:leave', () => {
      const sess = gameManager.getSocketSession(socket.id);
      if (sess) {
        socket.leave(sess.roomId);
      }
      gameManager.leaveRoom(socket.id);
    });

    socket.on('lobby:add_bot', (_payload, ack?: (r: unknown) => void) => {
      const sess = gameManager.getSocketSession(socket.id);
      if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
      const res = gameManager.addBot(sess.roomId, sess.token);
      ack?.({ ok: !res.error, error: res.error });
    });

    socket.on(
      'lobby:fill_bots',
      (payload: { targetCount: number }, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.fillBotsToCount(
          sess.roomId,
          sess.token,
          payload?.targetCount ?? 6
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'lobby:kick',
      (payload: { targetToken: string }, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.kickPlayer(
          sess.roomId,
          sess.token,
          payload?.targetToken ?? ''
        );
        if (res.kickedSocketId) {
          io.to(res.kickedSocketId).emit('room:kicked', {
            message: 'คุณถูกนำออกจากห้องโดยหัวหน้าห้อง',
          });
        }
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'lobby:settings',
      (payload: Partial<RoomSettings>, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.updateSettings(
          sess.roomId,
          sess.token,
          payload ?? {}
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'lobby:start',
      (
        payload?: { selectedForensicToken?: string },
        ack?: (r: unknown) => void
      ) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        if (payload && typeof payload.selectedForensicToken === 'string') {
          gameManager.updateSettings(sess.roomId, sess.token, {
            selectedForensicToken: payload.selectedForensicToken,
          });
        }
        const res = gameManager.startGame(sess.roomId, sess.token);
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'night:select',
      (
        payload: { meansId: string; evidenceId: string },
        ack?: (r: unknown) => void
      ) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.submitMurdererSelection(
          sess.roomId,
          sess.token,
          payload?.meansId ?? '',
          payload?.evidenceId ?? ''
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'night:secret_chat',
      (payload: { text: string }, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.submitNightSecretChat(
          sess.roomId,
          sess.token,
          payload?.text ?? ''
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'forensic:draft_bullet',
      (
        payload: { tileId: string; optionIndex: number },
        ack?: (r: unknown) => void
      ) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.updateForensicDraftBullet(
          sess.roomId,
          sess.token,
          payload?.tileId ?? '',
          payload?.optionIndex ?? -1
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'forensic:confirm_setup',
      (_payload, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.confirmForensicSetup(sess.roomId, sess.token);
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'forensic:replace_tile',
      (
        payload: {
          replaceTileId: string | null;
          newBulletIndex: number;
          extraAction?: { tileId: string; optionIndex: number };
        },
        ack?: (r: unknown) => void
      ) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.submitForensicReplace(
          sess.roomId,
          sess.token,
          payload?.replaceTileId ?? null,
          payload?.newBulletIndex ?? -1,
          payload?.extraAction
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'game:chat',
      (payload: { text: string }, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.submitChatMessage(
          sess.roomId,
          sess.token,
          payload?.text ?? ''
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on('game:ready', (_payload, ack?: (r: unknown) => void) => {
      const sess = gameManager.getSocketSession(socket.id);
      if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
      const res = gameManager.toggleReady(sess.roomId, sess.token);
      ack?.({ ok: !res.error, error: res.error });
    });

    socket.on('review:ready', (_payload, ack?: (r: unknown) => void) => {
      const sess = gameManager.getSocketSession(socket.id);
      if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
      const res = gameManager.toggleReviewReady(sess.roomId, sess.token);
      ack?.({ ok: !res.error, error: res.error });
    });

    socket.on('review:forensic_start', (_payload, ack?: (r: unknown) => void) => {
      const sess = gameManager.getSocketSession(socket.id);
      if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
      const res = gameManager.forensicStartAnalysis(sess.roomId, sess.token);
      ack?.({ ok: !res.error, error: res.error });
    });

    socket.on('analysis:finish_turn', (_payload, ack?: (r: unknown) => void) => {
      const sess = gameManager.getSocketSession(socket.id);
      if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
      const res = gameManager.finishSpeakerTurn(sess.roomId, sess.token);
      ack?.({ ok: !res.error, error: res.error });
    });

    socket.on(
      'analysis:decision',
      (payload: { action: 'skip' | 'solve' }, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const action = payload?.action === 'solve' ? 'solve' : 'skip';
        const res = gameManager.submitSpeakerDecision(
          sess.roomId,
          sess.token,
          action
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on('analysis:cancel_solve', (_payload, ack?: (r: unknown) => void) => {
      const sess = gameManager.getSocketSession(socket.id);
      if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
      const res = gameManager.cancelSolvePicking(sess.roomId, sess.token);
      ack?.({ ok: !res.error, error: res.error });
    });

    socket.on(
      'game:solve',
      (
        payload: { suspectToken: string; meansId: string; evidenceId: string },
        ack?: (r: unknown) => void
      ) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.submitSolveAttempt(
          sess.roomId,
          sess.token,
          payload?.suspectToken ?? '',
          payload?.meansId ?? '',
          payload?.evidenceId ?? ''
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'forensic:verdict',
      (payload: { verdict: 'yes' | 'no' }, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.submitForensicVerdict(
          sess.roomId,
          sess.token,
          payload?.verdict === 'yes' ? 'yes' : 'no'
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on(
      'game:witness_hunt',
      (payload: { targetToken: string }, ack?: (r: unknown) => void) => {
        const sess = gameManager.getSocketSession(socket.id);
        if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
        const res = gameManager.submitWitnessHunt(
          sess.roomId,
          sess.token,
          payload?.targetToken ?? ''
        );
        ack?.({ ok: !res.error, error: res.error });
      }
    );

    socket.on('game:play_again', (_payload, ack?: (r: unknown) => void) => {
      const sess = gameManager.getSocketSession(socket.id);
      if (!sess) return ack?.({ ok: false, error: 'ไม่ได้อยู่ในห้อง' });
      const res = gameManager.playAgain(sess.roomId, sess.token);
      ack?.({ ok: !res.error, error: res.error });
    });

    socket.on('disconnect', () => {
      gameManager.handleDisconnect(socket.id);
    });
  });

  // Mount Vite middleware in development, or serve static dist/ in production (Render.com)
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(
      `[CS Files] Server listening on http://0.0.0.0:${port} (${isProd ? 'production' : 'development'})`
    );
  });
}

startServer().catch((err) => {
  console.error('[CS Files] Failed to start server:', err);
  process.exit(1);
});
