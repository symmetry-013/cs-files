import React, { useState, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type { ClientGameState, RoomSettings } from './shared/types.ts';
import { TitleScreen } from './components/TitleScreen.tsx';
import { LobbyView } from './components/LobbyView.tsx';
import { GameBoard } from './components/GameBoard.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { soundFx } from './utils/sound.ts';
import type { SoundEffectName } from './utils/sound.ts';

const STORAGE_KEY = 'cs_files_session_v1';

interface SavedSession {
  playerToken: string;
  nickname: string;
  roomId: string;
}

function loadSavedSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSession>;
    if (parsed.playerToken && parsed.nickname && parsed.roomId) {
      return {
        playerToken: parsed.playerToken,
        nickname: parsed.nickname,
        roomId: parsed.roomId,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveSession(session: SavedSession) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

function clearSavedSession() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export default function App() {
  const socketRef = useRef<Socket | null>(null);
  const [gameState, setGameState] = useState<ClientGameState | null>(null);
  const [savedSession, setSavedSession] = useState<SavedSession | null>(() =>
    loadSavedSession()
  );
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [muted, setMuted] = useState(() => soundFx.isMuted());

  const urlRoomCode = (() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') ?? '').trim().toUpperCase();
    } catch {
      return '';
    }
  })();

  const showTransientError = useCallback((msg: string) => {
    setErrorMsg(msg);
    setTimeout(() => {
      setErrorMsg((curr) => (curr === msg ? null : curr));
    }, 5000);
  }, []);

  useEffect(() => {
    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;

    socket.on('state:update', (nextState: ClientGameState) => {
      setGameState(nextState);
    });

    socket.on('sfx:play', (payload: { sound: SoundEffectName }) => {
      if (payload?.sound) {
        soundFx.play(payload.sound);
      }
    });

    socket.on('room:kicked', (payload: { message?: string }) => {
      clearSavedSession();
      setSavedSession(null);
      setGameState(null);
      showTransientError(payload?.message ?? 'คุณถูกนำออกจากห้อง');
    });

    // Auto-restore on Socket.io reconnect if user was already in a room!
    socket.on('connect', () => {
      const current = loadSavedSession();
      if (current) {
        socket.emit(
          'room:join',
          {
            roomId: current.roomId,
            nickname: current.nickname,
            playerToken: current.playerToken,
          },
          (res: {
            ok?: boolean;
            state?: ClientGameState;
            roomId?: string;
            playerToken?: string;
            nickname?: string;
          }) => {
            if (res?.ok && res.state && res.roomId && res.playerToken && res.nickname) {
              const sess = {
                roomId: res.roomId,
                playerToken: res.playerToken,
                nickname: res.nickname,
              };
              saveSession(sess);
              setSavedSession(sess);
              setGameState(res.state);
            }
          }
        );
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [showTransientError]);

  const handleToggleMute = () => {
    setMuted(soundFx.toggleMute());
  };

  const handleCreateRoom = (nickname: string, quickSoloBots?: number) => {
    const socket = socketRef.current;
    if (!socket) return;
    setConnecting(true);
    setErrorMsg(null);
    const existingToken = loadSavedSession()?.playerToken;

    socket.emit(
      'room:create',
      { nickname, playerToken: existingToken },
      (res: {
        ok?: boolean;
        error?: string;
        roomId?: string;
        playerToken?: string;
        nickname?: string;
        state?: ClientGameState;
      }) => {
        setConnecting(false);
        if (!res?.ok || !res.state || !res.roomId || !res.playerToken || !res.nickname) {
          showTransientError(res?.error ?? 'ไม่สามารถสร้างห้องได้');
          return;
        }
        const sess = {
          roomId: res.roomId,
          playerToken: res.playerToken,
          nickname: res.nickname,
        };
        saveSession(sess);
        setSavedSession(sess);
        setGameState(res.state);
        soundFx.play('phase');

        if (quickSoloBots && quickSoloBots >= 5) {
          socket.emit('lobby:fill_bots', { targetCount: quickSoloBots });
        }
      }
    );
  };

  const handleJoinRoom = (
    roomId: string,
    nickname: string,
    overrideToken?: string
  ) => {
    const socket = socketRef.current;
    if (!socket) return;
    setConnecting(true);
    setErrorMsg(null);
    const token = overrideToken ?? loadSavedSession()?.playerToken;

    socket.emit(
      'room:join',
      { roomId, nickname, playerToken: token },
      (res: {
        ok?: boolean;
        error?: string;
        roomId?: string;
        playerToken?: string;
        nickname?: string;
        state?: ClientGameState;
      }) => {
        setConnecting(false);
        if (!res?.ok || !res.state || !res.roomId || !res.playerToken || !res.nickname) {
          showTransientError(res?.error ?? 'ไม่สามารถเข้าร่วมห้องได้');
          return;
        }
        const sess = {
          roomId: res.roomId,
          playerToken: res.playerToken,
          nickname: res.nickname,
        };
        saveSession(sess);
        setSavedSession(sess);
        setGameState(res.state);
        soundFx.play('phase');
      }
    );
  };

  const handleLeaveRoom = () => {
    socketRef.current?.emit('room:leave');
    clearSavedSession();
    setSavedSession(null);
    setGameState(null);
    setErrorMsg(null);
  };

  const emitAction = (event: string, payload?: unknown) => {
    socketRef.current?.emit(
      event,
      payload ?? {},
      (res: { ok?: boolean; error?: string }) => {
        if (res && res.ok === false && res.error) {
          showTransientError(res.error);
        }
      }
    );
  };

  return (
    <>
      {!gameState ? (
        <TitleScreen
          initialNickname={savedSession?.nickname ?? ''}
          initialRoomCode={urlRoomCode}
          savedSession={savedSession}
          connecting={connecting}
          errorMsg={errorMsg}
          muted={muted}
          onToggleMute={handleToggleMute}
          onOpenRules={() => setRulesOpen(true)}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={(rId, nick) => handleJoinRoom(rId, nick)}
          onReconnectSaved={() => {
            if (savedSession) {
              handleJoinRoom(
                savedSession.roomId,
                savedSession.nickname,
                savedSession.playerToken
              );
            }
          }}
          onDismissSaved={() => {
            clearSavedSession();
            setSavedSession(null);
          }}
        />
      ) : gameState.phase === 'LOBBY' ? (
        <LobbyView
          state={gameState}
          muted={muted}
          errorMsg={errorMsg}
          onToggleMute={handleToggleMute}
          onOpenRules={() => setRulesOpen(true)}
          onLeaveRoom={handleLeaveRoom}
          onAddBot={() => emitAction('lobby:add_bot')}
          onFillBots={(count) =>
            emitAction('lobby:fill_bots', { targetCount: count })
          }
          onKickPlayer={(targetToken) =>
            emitAction('lobby:kick', { targetToken })
          }
          onUpdateSettings={(patch: Partial<RoomSettings>) =>
            emitAction('lobby:settings', patch)
          }
          onStartGame={() => emitAction('lobby:start')}
          onSendChat={(text) => emitAction('game:chat', { text })}
        />
      ) : (
        <GameBoard
          state={gameState}
          muted={muted}
          errorMsg={errorMsg}
          onToggleMute={handleToggleMute}
          onOpenRules={() => setRulesOpen(true)}
          onLeaveRoom={handleLeaveRoom}
          onMurdererSelect={(meansId, evidenceId) =>
            emitAction('night:select', { meansId, evidenceId })
          }
          onSendNightSecretChat={(text) =>
            emitAction('night:secret_chat', { text })
          }
          onForensicDraftBullet={(tileId, optionIndex) =>
            emitAction('forensic:draft_bullet', { tileId, optionIndex })
          }
          onForensicConfirmSetup={() => emitAction('forensic:confirm_setup')}
          onForensicReplaceTile={(replaceTileId, newBulletIndex, extraAction) =>
            emitAction('forensic:replace_tile', {
              replaceTileId,
              newBulletIndex,
              extraAction,
            })
          }
          onSendChat={(text) => emitAction('game:chat', { text })}
          onToggleReady={() => emitAction('game:ready')}
          onToggleReviewReady={() => emitAction('review:ready')}
          onForensicStartAnalysis={() => emitAction('review:forensic_start')}
          onFinishTurn={() => emitAction('analysis:finish_turn')}
          onSpeakerDecision={(action) =>
            emitAction('analysis:decision', { action })
          }
          onCancelSolvePicking={() => emitAction('analysis:cancel_solve')}
          onSubmitSolve={(suspectToken, meansId, evidenceId) =>
            emitAction('game:solve', { suspectToken, meansId, evidenceId })
          }
          onForensicVerdict={(verdict) =>
            emitAction('forensic:verdict', { verdict })
          }
          onPickWitness={(targetToken) =>
            emitAction('game:witness_hunt', { targetToken })
          }
          onPlayAgain={() => emitAction('game:play_again')}
        />
      )}

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </>
  );
}
