import crypto from 'node:crypto';
import type {
  ActiveSceneTile,
  AiPersonality,
  AnalysisTimeOption,
  ChatMessage,
  ClientGameState,
  EventTile,
  EvidenceCard,
  GameOverSummary,
  GamePhase,
  MeansCard,
  PendingSolve,
  PublicPlayerView,
  RoleType,
  RoomSettings,
  SceneTile,
  SecretKnowledge,
  SolveAttempt,
  TurnStage,
  VerdictAnnouncement,
  WitnessShotResult,
} from '../shared/types.ts';
import {
  AI_PERSONALITIES,
  CAUSE_OF_DEATH_TILE,
  EVENT_TILES,
  EVIDENCE_DECK,
  FEMALE_THAI_NICKNAMES,
  LOCATION_TILE,
  MALE_THAI_NICKNAMES,
  MEANS_DECK,
  ROLE_METADATA,
  SCENE_TILES,
} from '../shared/gameData.ts';
import {
  generateBotDiscussionTurn,
  generatePostGameReactions,
  getAiProviderStatus,
  pickAiForensicBullets,
  pickAiForensicReplace,
  pickAiMurdererCards,
  pickAiWitnessTarget,
  pickBestDeductionSolve,
  pickBestForensicBulletByKeywords,
  pickBestForensicReplaceByKeywords,
} from './aiEngine.ts';
import type { CompactPlayerSummary } from './aiEngine.ts';

interface ServerPlayer {
  token: string;
  socketId: string | null;
  nickname: string;
  isHost: boolean;
  isBot: boolean;
  isBotControlled: boolean;
  connected: boolean;
  role: RoleType | null;
  hasBadge: boolean;
  isReady: boolean;
  seatIndex: number;
  personality: AiPersonality | null;
  meansCards: MeansCard[];
  evidenceCards: EvidenceCard[];
}

interface ServerRoom {
  roomId: string;
  phase: GamePhase;
  round: number;
  maxRounds: number;
  settings: RoomSettings;
  players: ServerPlayer[];
  usedNicknamesHistory: Set<string>;
  // Secret game state
  murdererToken: string | null;
  accompliceTokens: string[];
  witnessToken: string | null;
  forensicToken: string | null;
  solutionMeans: MeansCard | null;
  solutionEvidence: EvidenceCard | null;
  // Board state
  activeTiles: ActiveSceneTile[];
  remainingSceneDeck: SceneTile[];
  remainingEventDeck: EventTile[];
  activeEvent: EventTile | null;
  pendingReplacementTile: SceneTile | null;
  pendingSolve: (PendingSolve & { isActuallyCorrect: boolean }) | null;
  activeVerdict: VerdictAnnouncement | null;
  witnessShot: WitnessShotResult | null;
  pausedTimerRemainingMs: number | null;
  partialFeedbackUsedThisRound: boolean;
  // Timers & queues
  timerEndsAt: number | null;
  timerDurationSec: number;
  analysisQueue: string[];
  currentSpeakerIndex: number;
  roundSpeakingBotTokens: Set<string>;
  turnStage: TurnStage;
  spotlightNonce: number;
  phaseTimeout: ReturnType<typeof setTimeout> | null;
  botTimers: Array<ReturnType<typeof setTimeout>>;
  blackoutTimer: ReturnType<typeof setTimeout> | null;
  lastReactiveAiAt: number;
  typingBotName: string | null;
  // Logs
  solveAttempts: SolveAttempt[];
  chat: ChatMessage[];
  nightSecretChat: ChatMessage[];
  gameOver: GameOverSummary | null;
  createdAt: number;
  lastActivityAt: number;
}

type BroadcastFn = (room: ServerRoom) => void;
type SoundEmitFn = (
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
) => void;

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateRoomId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function generateToken(): string {
  return crypto.randomBytes(12).toString('hex');
}

function makeChatId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export class GameManager {
  private rooms = new Map<string, ServerRoom>();
  private socketToRoom = new Map<string, { roomId: string; token: string }>();
  private broadcast: BroadcastFn;
  private emitSound: SoundEmitFn;

  constructor(broadcast: BroadcastFn, emitSound: SoundEmitFn) {
    this.broadcast = broadcast;
    this.emitSound = emitSound;

    // Clean up abandoned rooms older than 4 hours
    setInterval(() => {
      const now = Date.now();
      for (const [id, room] of this.rooms.entries()) {
        const hasConnectedHuman = room.players.some(
          (p) => !p.isBot && p.connected
        );
        if (!hasConnectedHuman && now - room.lastActivityAt > 4 * 60 * 60 * 1000) {
          this.clearRoomTimers(room);
          this.rooms.delete(id);
        }
      }
    }, 15 * 60 * 1000);
  }

  public getRoom(roomId: string): ServerRoom | undefined {
    return this.rooms.get(roomId.toUpperCase());
  }

  public getSocketSession(socketId: string) {
    return this.socketToRoom.get(socketId);
  }

  private clearRoomTimers(room: ServerRoom) {
    if (room.phaseTimeout) {
      clearTimeout(room.phaseTimeout);
      room.phaseTimeout = null;
    }
    if (room.blackoutTimer) {
      clearTimeout(room.blackoutTimer);
      room.blackoutTimer = null;
    }
    for (const t of room.botTimers) {
      clearTimeout(t);
    }
    room.botTimers = [];
    room.typingBotName = null;
  }

  private clearTurnTimers(room: ServerRoom) {
    if (room.phaseTimeout) {
      clearTimeout(room.phaseTimeout);
      room.phaseTimeout = null;
    }
    for (const t of room.botTimers) {
      clearTimeout(t);
    }
    room.botTimers = [];
    room.typingBotName = null;
  }

  private getCurrentSpeakerToken(room: ServerRoom): string | null {
    if (room.phase !== 'INVESTIGATION') return null;
    return room.analysisQueue[room.currentSpeakerIndex] ?? null;
  }

  private pushMessage(
    room: ServerRoom,
    msg: Omit<ChatMessage, 'id' | 'timestamp'>
  ) {
    room.chat.push({
      ...msg,
      id: makeChatId(),
      timestamp: Date.now(),
    });
    if (room.chat.length > 120) {
      room.chat = room.chat.slice(-120);
    }
    room.lastActivityAt = Date.now();
  }

  private pickFreshBotIdentity(
    room: ServerRoom,
    usedPersonalities: Set<string>
  ): { nickname: string; personality: AiPersonality } {
    let availablePersonalities = AI_PERSONALITIES.filter(
      (p) => !usedPersonalities.has(p.id)
    );
    if (availablePersonalities.length === 0) {
      availablePersonalities = [...AI_PERSONALITIES];
    }
    const personality =
      availablePersonalities[
        Math.floor(Math.random() * availablePersonalities.length)
      ];
    usedPersonalities.add(personality.id);

    const pool =
      personality.gender === 'male'
        ? MALE_THAI_NICKNAMES
        : FEMALE_THAI_NICKNAMES;

    const currentNames = new Set(room.players.map((p) => p.nickname));
    let candidates = pool.filter(
      (n) => !currentNames.has(n) && !room.usedNicknamesHistory.has(n)
    );
    if (candidates.length === 0) {
      // Reset history for this gender if exhausted, still keeping current room unique
      candidates = pool.filter((n) => !currentNames.has(n));
    }
    const nickname =
      candidates.length > 0
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : `${personality.gender === 'male' ? 'สายสืบ' : 'หมวด'}${Math.floor(Math.random() * 90 + 10)}`;

    room.usedNicknamesHistory.add(nickname);
    return { nickname, personality };
  }

  // ============================================================================
  // ROOM MANAGEMENT: CREATE / JOIN / REJOIN / DISCONNECT
  // ============================================================================
  public createRoom(
    socketId: string,
    nicknameRaw: string,
    existingToken?: string
  ): { room?: ServerRoom; player?: ServerPlayer; error?: string } {
    const nickname = nicknameRaw.trim().slice(0, 18);
    if (!nickname) {
      return { error: 'กรุณากรอกชื่อเล่นก่อนสร้างห้อง' };
    }

    let roomId = generateRoomId();
    while (this.rooms.has(roomId)) {
      roomId = generateRoomId();
    }

    const token = existingToken?.trim() || generateToken();
    const host: ServerPlayer = {
      token,
      socketId,
      nickname,
      isHost: true,
      isBot: false,
      isBotControlled: false,
      connected: true,
      role: null,
      hasBadge: true,
      isReady: false,
      seatIndex: 0,
      personality: null,
      meansCards: [],
      evidenceCards: [],
    };

    const room: ServerRoom = {
      roomId,
      phase: 'LOBBY',
      round: 0,
      maxRounds: 3,
      settings: {
        forensicMode: 'random',
        selectedForensicToken: 'RANDOM',
        useEventTiles: true,
        doubleAccompliceAtTen: true,
        analysisTimeSec: 60,
      },
      players: [host],
      usedNicknamesHistory: new Set([nickname]),
      murdererToken: null,
      accompliceTokens: [],
      witnessToken: null,
      forensicToken: null,
      solutionMeans: null,
      solutionEvidence: null,
      activeTiles: [],
      remainingSceneDeck: [],
      remainingEventDeck: [],
      activeEvent: null,
      pendingReplacementTile: null,
      pendingSolve: null,
      activeVerdict: null,
      witnessShot: null,
      pausedTimerRemainingMs: null,
      partialFeedbackUsedThisRound: false,
      timerEndsAt: null,
      timerDurationSec: 60,
      analysisQueue: [],
      currentSpeakerIndex: 0,
      roundSpeakingBotTokens: new Set(),
      turnStage: null,
      spotlightNonce: 0,
      phaseTimeout: null,
      botTimers: [],
      blackoutTimer: null,
      lastReactiveAiAt: 0,
      typingBotName: null,
      solveAttempts: [],
      chat: [],
      nightSecretChat: [],
      gameOver: null,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
    };

    this.rooms.set(roomId, room);
    this.socketToRoom.set(socketId, { roomId, token });
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `${nickname} เปิดแฟ้มคดีห้อง ${roomId} แล้ว (รองรับ 5–12 ผู้เล่น)`,
      kind: 'system',
    });

    return { room, player: host };
  }

  public joinOrRejoinRoom(
    socketId: string,
    roomIdRaw: string,
    nicknameRaw: string,
    playerToken?: string
  ): { room?: ServerRoom; player?: ServerPlayer; error?: string; reconnected?: boolean } {
    const roomId = roomIdRaw.trim().toUpperCase();
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: `ไม่พบห้องรหัส "${roomId}" กรุณาตรวจสอบรหัสห้องอีกครั้ง` };
    }

    const nickname = nicknameRaw.trim().slice(0, 18);

    // 1. Try persistent token match first (auto-reconnect / AI Takeover restore)
    let existing = playerToken
      ? room.players.find((p) => p.token === playerToken && !p.isBot)
      : undefined;

    // 2. Fallback: match disconnected human by exact nickname
    if (!existing && nickname) {
      existing = room.players.find(
        (p) =>
          !p.isBot &&
          !p.connected &&
          p.nickname.toLowerCase() === nickname.toLowerCase()
      );
    }

    if (existing) {
      const wasTakeover = existing.isBotControlled;
      existing.socketId = socketId;
      existing.connected = true;
      existing.isBotControlled = false;
      this.socketToRoom.set(socketId, { roomId, token: existing.token });
      room.lastActivityAt = Date.now();

      if (wasTakeover || room.phase !== 'LOBBY') {
        this.pushMessage(room, {
          senderToken: null,
          senderName: 'ระบบ',
          text: `${existing.nickname} กลับเข้าสู่ห้องแล้ว — คืนสิทธิ์การควบคุมเต็มรูปแบบทันที`,
          kind: 'system',
        });
      }
      return { room, player: existing, reconnected: true };
    }

    // 3. New player joining
    if (!nickname) {
      return { error: 'กรุณากรอกชื่อเล่นก่อนเข้าห้อง' };
    }
    if (room.phase !== 'LOBBY') {
      return {
        error:
          'คดีนี้กำลังดำเนินการอยู่ (หากคุณหลุดออกจากเกม กรุณาใช้ชื่อเดิมหรือเบราว์เซอร์เดิมเพื่อกลับเข้าควบคุม)',
      };
    }
    if (room.players.length >= 12) {
      return { error: 'ห้องนี้มีผู้เล่นครบ 12 คนแล้ว' };
    }

    // Ensure unique nickname
    let finalName = nickname;
    let suffix = 2;
    while (
      room.players.some(
        (p) => p.nickname.toLowerCase() === finalName.toLowerCase()
      )
    ) {
      finalName = `${nickname.slice(0, 15)}${suffix++}`;
    }

    const token = playerToken?.trim() || generateToken();
    const player: ServerPlayer = {
      token,
      socketId,
      nickname: finalName,
      isHost: room.players.every((p) => p.isBot),
      isBot: false,
      isBotControlled: false,
      connected: true,
      role: null,
      hasBadge: true,
      isReady: false,
      seatIndex: room.players.length,
      personality: null,
      meansCards: [],
      evidenceCards: [],
    };

    room.players.push(player);
    room.usedNicknamesHistory.add(finalName);
    this.socketToRoom.set(socketId, { roomId, token });
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `${finalName} เข้าร่วมทีมสืบสวน`,
      kind: 'system',
    });

    return { room, player, reconnected: false };
  }

  public handleDisconnect(socketId: string) {
    const sess = this.socketToRoom.get(socketId);
    if (!sess) return;
    this.socketToRoom.delete(socketId);

    const room = this.rooms.get(sess.roomId);
    if (!room) return;

    const player = room.players.find((p) => p.token === sess.token);
    if (!player || player.socketId !== socketId) return;

    player.connected = false;
    player.socketId = null;

    if (room.phase === 'LOBBY') {
      // Keep in lobby briefly for page refresh, just broadcast connection status
      this.broadcast(room);
      return;
    }

    // MID-GAME DISCONNECT -> AI TAKEOVER (NEVER REMOVE PLAYER!)
    player.isBotControlled = true;
    if (!player.personality) {
      const usedP = new Set(
        room.players.map((p) => p.personality?.id).filter(Boolean) as string[]
      );
      const avail = AI_PERSONALITIES.filter((p) => !usedP.has(p.id));
      player.personality =
        (avail.length > 0 ? avail : AI_PERSONALITIES)[
          Math.floor(
            Math.random() *
              (avail.length > 0 ? avail.length : AI_PERSONALITIES.length)
          )
        ];
    }

    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `${player.nickname} ขาดการเชื่อมต่อ — ระบบ AI เข้าควบคุมแทนชั่วคราว (AI Takeover) เพื่อไม่ให้เกมสะดุด`,
      kind: 'system',
    });

    // If they were blocking a critical turn, let AI take over smoothly
    if (room.phase === 'NIGHT' && room.murdererToken === player.token && !room.solutionMeans) {
      this.scheduleAiMurdererNightPick(room);
    } else if (room.phase === 'FORENSIC_SETUP' && room.forensicToken === player.token) {
      this.scheduleAiForensicSetup(room);
    } else if (room.phase === 'PRE_ANALYSIS_REVIEW') {
      if (player.role !== 'forensic' && player.hasBadge && !player.isReady) {
        const autoReady = setTimeout(() => {
          if (room.phase === 'PRE_ANALYSIS_REVIEW' && player.isBotControlled) {
            player.isReady = true;
            this.broadcast(room);
            this.checkPreAnalysisAllReady(room);
          }
        }, 4000);
        room.botTimers.push(autoReady);
      }
    } else if (room.phase === 'FORENSIC_REPLACE' && room.forensicToken === player.token) {
      this.scheduleAiForensicReplace(room);
    } else if (room.phase === 'WITNESS_HUNT' && room.murdererToken === player.token) {
      this.scheduleAiWitnessHunt(room);
    } else if (room.phase === 'INVESTIGATION') {
      if (room.pendingSolve && room.forensicToken === player.token) {
        this.scheduleAiForensicVerdict(room);
      }
      if (this.getCurrentSpeakerToken(room) === player.token) {
        if (room.turnStage === 'SPEAKING') {
          this.scheduleCurrentSpeakerBotTurn(room, player);
        } else if (
          room.turnStage === 'DECISION_PROMPT' ||
          room.turnStage === 'SOLVE_PICKING'
        ) {
          this.advanceToNextSpeaker(room);
          return;
        }
      }
      this.checkAllHumansReady(room);
    }

    this.broadcast(room);
  }

  public leaveRoom(socketId: string) {
    const sess = this.socketToRoom.get(socketId);
    if (!sess) return;
    this.socketToRoom.delete(socketId);

    const room = this.rooms.get(sess.roomId);
    if (!room) return;

    const idx = room.players.findIndex((p) => p.token === sess.token);
    if (idx === -1) return;
    const player = room.players[idx];

    if (room.phase === 'LOBBY') {
      room.players.splice(idx, 1);
      if (room.settings.selectedForensicToken === player.token) {
        room.settings.selectedForensicToken = 'RANDOM';
      }
      if (player.isHost) {
        const nextHuman = room.players.find((p) => !p.isBot);
        if (nextHuman) nextHuman.isHost = true;
      }
      this.reindexSeats(room);
      this.pushMessage(room, {
        senderToken: null,
        senderName: 'ระบบ',
        text: `${player.nickname} ออกจากห้อง`,
        kind: 'system',
      });
      if (room.players.every((p) => p.isBot)) {
        this.clearRoomTimers(room);
        this.rooms.delete(room.roomId);
      } else {
        this.broadcast(room);
      }
    } else {
      // Mid-game voluntary leave also hands over to AI Takeover so game never breaks
      player.connected = false;
      player.socketId = null;
      player.isBotControlled = true;
      if (!player.personality) {
        player.personality =
          AI_PERSONALITIES[Math.floor(Math.random() * AI_PERSONALITIES.length)];
      }
      this.pushMessage(room, {
        senderToken: null,
        senderName: 'ระบบ',
        text: `${player.nickname} ออกจากห้องชั่วคราว — AI Takeover เข้าควบคุมแทน`,
        kind: 'system',
      });
      if (
        room.phase === 'INVESTIGATION' &&
        this.getCurrentSpeakerToken(room) === player.token
      ) {
        if (room.turnStage === 'SPEAKING') {
          this.scheduleCurrentSpeakerBotTurn(room, player);
        } else if (
          room.turnStage === 'DECISION_PROMPT' ||
          room.turnStage === 'SOLVE_PICKING'
        ) {
          this.advanceToNextSpeaker(room);
          return;
        }
      }
      this.broadcast(room);
    }
  }

  private reindexSeats(room: ServerRoom) {
    room.players.forEach((p, idx) => {
      p.seatIndex = idx;
    });
  }

  // ============================================================================
  // HOST LOBBY CONTROLS
  // ============================================================================
  private assertHost(roomId: string, token: string): { room?: ServerRoom; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'ไม่พบห้อง' };
    const actor = room.players.find((p) => p.token === token);
    if (!actor || !actor.isHost) {
      return { error: 'เฉพาะหัวหน้าห้อง (Host) เท่านั้นที่ทำรายการนี้ได้' };
    }
    return { room };
  }

  public addBot(roomId: string, hostToken: string): { error?: string } {
    const { room, error } = this.assertHost(roomId, hostToken);
    if (error || !room) return { error };
    if (room.phase !== 'LOBBY') return { error: 'เพิ่มบอทได้เฉพาะในหน้าล็อบบี้เท่านั้น' };
    if (room.players.length >= 12) return { error: 'ผู้เล่นครบ 12 คนแล้ว' };

    const usedP = new Set(
      room.players.map((p) => p.personality?.id).filter(Boolean) as string[]
    );
    const { nickname, personality } = this.pickFreshBotIdentity(room, usedP);

    room.players.push({
      token: `bot_${generateToken()}`,
      socketId: null,
      nickname,
      isHost: false,
      isBot: true,
      isBotControlled: true,
      connected: true,
      role: null,
      hasBadge: true,
      isReady: false,
      seatIndex: room.players.length,
      personality,
      meansCards: [],
      evidenceCards: [],
    });

    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `เพิ่มบอท AI "${nickname}" (${personality.label}) เข้าสู่โต๊ะสืบสวน`,
      kind: 'system',
    });
    this.broadcast(room);
    return {};
  }

  public fillBotsToCount(
    roomId: string,
    hostToken: string,
    targetCount: number
  ): { error?: string } {
    const { room, error } = this.assertHost(roomId, hostToken);
    if (error || !room) return { error };
    if (room.phase !== 'LOBBY') return { error: 'เพิ่มบอทได้เฉพาะในหน้าล็อบบี้' };
    const clamped = Math.max(5, Math.min(12, targetCount));
    const usedP = new Set(
      room.players.map((p) => p.personality?.id).filter(Boolean) as string[]
    );
    let added = 0;
    while (room.players.length < clamped) {
      const { nickname, personality } = this.pickFreshBotIdentity(room, usedP);
      room.players.push({
        token: `bot_${generateToken()}`,
        socketId: null,
        nickname,
        isHost: false,
        isBot: true,
        isBotControlled: true,
        connected: true,
        role: null,
        hasBadge: true,
        isReady: false,
        seatIndex: room.players.length,
        personality,
        meansCards: [],
        evidenceCards: [],
      });
      added++;
    }
    if (added > 0) {
      this.pushMessage(room, {
        senderToken: null,
        senderName: 'ระบบ',
        text: `เติมบอท AI เพิ่ม ${added} คน รวมผู้เล่น ${room.players.length} คน`,
        kind: 'system',
      });
      this.broadcast(room);
    }
    return {};
  }

  public kickPlayer(
    roomId: string,
    hostToken: string,
    targetToken: string
  ): { kickedSocketId?: string | null; error?: string } {
    const { room, error } = this.assertHost(roomId, hostToken);
    if (error || !room) return { error };
    if (room.phase !== 'LOBBY') return { error: 'เตะผู้เล่นได้เฉพาะในหน้าล็อบบี้' };
    if (targetToken === hostToken) return { error: 'ไม่สามารถเตะตัวเองได้' };

    const idx = room.players.findIndex((p) => p.token === targetToken);
    if (idx === -1) return { error: 'ไม่พบผู้เล่นดังกล่าว' };

    const [removed] = room.players.splice(idx, 1);
    if (removed.socketId) {
      this.socketToRoom.delete(removed.socketId);
    }
    if (room.settings.selectedForensicToken === removed.token) {
      room.settings.selectedForensicToken = 'RANDOM';
    }
    this.reindexSeats(room);
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `${removed.nickname} ถูกนำออกจากห้องโดยหัวหน้าห้อง`,
      kind: 'system',
    });
    this.broadcast(room);
    return { kickedSocketId: removed.socketId };
  }

  public updateSettings(
    roomId: string,
    hostToken: string,
    patch: Partial<RoomSettings>
  ): { error?: string } {
    const { room, error } = this.assertHost(roomId, hostToken);
    if (error || !room) return { error };
    if (room.phase !== 'LOBBY') return { error: 'เปลี่ยนการตั้งค่าได้เฉพาะในหน้าล็อบบี้' };

    const validAnalysisTimes: AnalysisTimeOption[] = [30, 45, 60, 90, 120];
    const nextSettings: RoomSettings = { ...room.settings };
    if (
      patch.forensicMode === 'random' ||
      patch.forensicMode === 'human_only' ||
      patch.forensicMode === 'ai_only'
    ) {
      nextSettings.forensicMode = patch.forensicMode;
    }
    if (typeof patch.selectedForensicToken === 'string') {
      const target = patch.selectedForensicToken.trim();
      if (
        target === 'RANDOM' ||
        room.players.some((p) => p.token === target)
      ) {
        nextSettings.selectedForensicToken = target;
      } else {
        nextSettings.selectedForensicToken = 'RANDOM';
      }
    }
    if (typeof patch.useEventTiles === 'boolean') {
      nextSettings.useEventTiles = patch.useEventTiles;
    }
    if (typeof patch.doubleAccompliceAtTen === 'boolean') {
      nextSettings.doubleAccompliceAtTen = patch.doubleAccompliceAtTen;
    }
    if (
      typeof patch.analysisTimeSec === 'number' &&
      validAnalysisTimes.includes(patch.analysisTimeSec as AnalysisTimeOption)
    ) {
      nextSettings.analysisTimeSec = patch.analysisTimeSec as AnalysisTimeOption;
    }

    room.settings = nextSettings;
    this.broadcast(room);
    return {};
  }

  // ============================================================================
  // START GAME & ROLE DISTRIBUTION (5 TO 12 PLAYERS)
  // ============================================================================
  public startGame(roomId: string, hostToken: string): { error?: string } {
    const { room, error } = this.assertHost(roomId, hostToken);
    if (error || !room) return { error };
    if (room.phase !== 'LOBBY') return { error: 'เกมกำลังเล่นอยู่แล้ว' };
    if (room.players.length < 5 || room.players.length > 12) {
      return {
        error: `ต้องมีผู้เล่น 5 ถึง 12 คนจึงจะเริ่มเกมได้ (ขณะนี้มี ${room.players.length} คน — กดเติมบอท AI ได้เลย)`,
      };
    }

    this.clearRoomTimers(room);

    // Preserve bot names shown in Lobby (so Host's chosen Forensic bot stays exact); only fill missing identities
    const usedPersonalities = new Set<string>(
      room.players
        .filter((p) => p.isBot && p.personality)
        .map((p) => p.personality!.id)
    );

    for (const p of room.players) {
      if (p.isBot) {
        if (!p.personality || !p.nickname) {
          const fresh = this.pickFreshBotIdentity(room, usedPersonalities);
          p.nickname = fresh.nickname;
          p.personality = fresh.personality;
        }
        p.isBotControlled = true;
      } else {
        p.isBotControlled = !p.connected;
      }
      p.role = null;
      p.hasBadge = true;
      p.isReady = false;
      p.meansCards = [];
      p.evidenceCards = [];
    }

    const total = room.players.length;

    // 1. Choose Forensic Scientist: Lock specific player if Host selected one, else Random
    const lockedForensic =
      room.settings.selectedForensicToken &&
      room.settings.selectedForensicToken !== 'RANDOM'
        ? room.players.find(
            (p) => p.token === room.settings.selectedForensicToken
          )
        : undefined;

    let forensic: ServerPlayer;
    if (lockedForensic) {
      forensic = lockedForensic;
    } else {
      room.settings.selectedForensicToken = 'RANDOM';
      let forensicCandidates = [...room.players];
      if (room.settings.forensicMode === 'human_only') {
        const humans = room.players.filter((p) => !p.isBot && p.connected);
        if (humans.length > 0) forensicCandidates = humans;
      } else if (room.settings.forensicMode === 'ai_only') {
        const bots = room.players.filter((p) => p.isBot);
        if (bots.length > 0) forensicCandidates = bots;
      }
      forensic =
        forensicCandidates[
          Math.floor(Math.random() * forensicCandidates.length)
        ];
    }

    forensic.role = 'forensic';
    forensic.hasBadge = false; // Forensic does not hold a Police Badge
    room.forensicToken = forensic.token;

    // 2. Build remaining role pool (100% accurate 5-12 player distribution)
    const others = shuffle(
      room.players.filter((p) => p.token !== forensic.token)
    );
    const rolePool: RoleType[] = ['murderer'];
    if (total >= 6) {
      rolePool.push('accomplice');
      rolePool.push('witness');
    }
    if (total >= 10 && room.settings.doubleAccompliceAtTen) {
      rolePool.push('accomplice');
    }
    while (rolePool.length < others.length) {
      rolePool.push('investigator');
    }

    const shuffledRoles = shuffle(rolePool);
    room.accompliceTokens = [];
    room.witnessToken = null;
    room.murdererToken = null;

    others.forEach((player, i) => {
      const r = shuffledRoles[i];
      player.role = r;
      if (r === 'murderer') room.murdererToken = player.token;
      if (r === 'accomplice') room.accompliceTokens.push(player.token);
      if (r === 'witness') room.witnessToken = player.token;
    });

    // 3. Deal 4 Blue (Means) + 4 Red (Evidence) cards to every non-Forensic player
    const meansDeck = shuffle(MEANS_DECK);
    const evidenceDeck = shuffle(EVIDENCE_DECK);
    let mCursor = 0;
    let eCursor = 0;

    for (const p of room.players) {
      if (p.role === 'forensic') continue;
      p.meansCards = meansDeck.slice(mCursor, mCursor + 4);
      mCursor += 4;
      p.evidenceCards = evidenceDeck.slice(eCursor, eCursor + 4);
      eCursor += 4;
    }

    // 4. Prepare Scene Tiles & Event Deck
    const sceneShuffled = shuffle(SCENE_TILES);
    const initialScenes = sceneShuffled.slice(0, 4);
    room.remainingSceneDeck = sceneShuffled.slice(4);
    room.remainingEventDeck = shuffle(EVENT_TILES);
    room.activeEvent = null;
    room.pendingReplacementTile = null;
    room.partialFeedbackUsedThisRound = false;

    room.activeTiles = [
      { ...CAUSE_OF_DEATH_TILE, bulletIndex: null },
      { ...LOCATION_TILE, bulletIndex: null },
      ...initialScenes.map((t) => ({ ...t, bulletIndex: null })),
    ];

    room.solutionMeans = null;
    room.solutionEvidence = null;
    room.pendingSolve = null;
    room.activeVerdict = null;
    room.witnessShot = null;
    room.pausedTimerRemainingMs = null;
    room.analysisQueue = [];
    room.currentSpeakerIndex = 0;
    room.roundSpeakingBotTokens = new Set();
    room.turnStage = null;
    room.spotlightNonce = 0;
    room.solveAttempts = [];
    room.gameOver = null;
    room.round = 1;
    room.phase = 'NIGHT';
    room.chat = [];
    room.nightSecretChat = [];

    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `เริ่มคดีใหม่! นักนิติวิทยาศาสตร์ในคดีนี้คือ "${forensic.nickname}" — ขั้นตอนที่ 1/2: กำลังรอฆาตกรเลือกการ์ดอาวุธ (สีฟ้า) และการ์ดหลักฐาน (สีแดง) ภายใน 60 วินาที...`,
      kind: 'system',
    });

    this.setPhaseTimer(room, 60, () => this.autoCompleteNight(room));
    this.emitSound(room.roomId, 'phase');
    this.broadcast(room);

    // If Murderer is AI or bot-controlled, trigger AI Night Pick (within 5 seconds)
    const murderer = room.players.find((p) => p.token === room.murdererToken);
    if (murderer && murderer.isBotControlled) {
      this.scheduleAiMurdererNightPick(room);
    }

    return {};
  }

  private setPhaseTimer(
    room: ServerRoom,
    seconds: number,
    onExpire: () => void
  ) {
    if (room.phaseTimeout) {
      clearTimeout(room.phaseTimeout);
      room.phaseTimeout = null;
    }
    room.timerDurationSec = seconds;
    room.timerEndsAt = Date.now() + seconds * 1000;
    room.phaseTimeout = setTimeout(() => {
      room.phaseTimeout = null;
      onExpire();
    }, seconds * 1000);
  }

  // ============================================================================
  // NIGHT PHASE
  // ============================================================================
  private scheduleAiMurdererNightPick(room: ServerRoom) {
    const t = setTimeout(async () => {
      if (room.phase !== 'NIGHT' || room.solutionMeans) return;
      const murderer = room.players.find((p) => p.token === room.murdererToken);
      if (!murderer || !murderer.isBotControlled) return;

      const pick = await pickAiMurdererCards(
        murderer.meansCards,
        murderer.evidenceCards
      );
      if (room.phase !== 'NIGHT' || room.solutionMeans) return;
      this.submitMurdererSelection(
        room.roomId,
        murderer.token,
        pick.meansId,
        pick.evidenceId
      );
    }, 2600);
    room.botTimers.push(t);
  }

  private autoCompleteNight(room: ServerRoom) {
    if (room.phase !== 'NIGHT') return;
    const murderer = room.players.find((p) => p.token === room.murdererToken);
    if (!murderer) return;
    const m =
      murderer.meansCards[Math.floor(Math.random() * murderer.meansCards.length)];
    const e =
      murderer.evidenceCards[
        Math.floor(Math.random() * murderer.evidenceCards.length)
      ];
    this.submitMurdererSelection(room.roomId, murderer.token, m.id, e.id);
  }

  public submitMurdererSelection(
    roomId: string,
    playerToken: string,
    meansId: string,
    evidenceId: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'NIGHT') {
      return { error: 'ไม่อยู่ในช่วงเวลากลางคืน' };
    }
    if (room.murdererToken !== playerToken) {
      return { error: 'เฉพาะฆาตกรเท่านั้นที่เลือกอาวุธและหลักฐานได้' };
    }
    const murderer = room.players.find((p) => p.token === playerToken);
    if (!murderer) return { error: 'ไม่พบข้อมูลฆาตกร' };

    const means = murderer.meansCards.find((c) => c.id === meansId);
    const evidence = murderer.evidenceCards.find((c) => c.id === evidenceId);
    if (!means || !evidence) {
      return { error: 'ไพ่ที่เลือกไม่อยู่ในมือของคุณ' };
    }

    room.solutionMeans = means;
    room.solutionEvidence = evidence;

    // Advance to Stage 2: Forensic Setup (Round 1 — 60s)
    this.clearRoomTimers(room);
    room.phase = 'FORENSIC_SETUP';
    room.round = 1;

    const forensic = room.players.find((p) => p.token === room.forensicToken);
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `ขั้นตอนที่ 2/2: ฆาตกรเลือกอาวุธและหลักฐานเสร็จแล้ว! นักนิติวิทยาศาสตร์ (${forensic?.nickname ?? ''}) มีเวลา 60 วินาที (1 นาที) ในการวางแผ่นป้ายเบาะแส...`,
      kind: 'system',
    });

    this.setPhaseTimer(room, 60, () => this.autoCompleteForensicSetup(room));
    this.emitSound(room.roomId, 'phase');
    this.broadcast(room);

    if (forensic && forensic.isBotControlled) {
      this.scheduleAiForensicSetup(room);
    }

    return {};
  }

  public submitNightSecretChat(
    roomId: string,
    playerToken: string,
    rawText: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'NIGHT') {
      return { error: 'ช่องแชทลับใช้ได้เฉพาะช่วงคืนเกิดเหตุ (ขั้นตอนที่ 1) เท่านั้น' };
    }
    const player = room.players.find((p) => p.token === playerToken);
    if (!player) return { error: 'ไม่พบข้อมูลผู้เล่น' };
    if (player.role !== 'murderer' && player.role !== 'accomplice') {
      return { error: 'เฉพาะฆาตกรและผู้สมรู้ร่วมคิดเท่านั้นที่ใช้ช่องแชทลับได้' };
    }
    const text = rawText.trim().slice(0, 220);
    if (!text) return {};

    room.nightSecretChat.push({
      id: makeChatId(),
      senderToken: player.token,
      senderName:
        player.role === 'murderer'
          ? `${player.nickname} (ฆาตกร)`
          : `${player.nickname} (ผู้สมรู้ร่วมคิด)`,
      text,
      kind: 'chat',
      timestamp: Date.now(),
    });
    if (room.nightSecretChat.length > 40) {
      room.nightSecretChat = room.nightSecretChat.slice(-40);
    }
    room.lastActivityAt = Date.now();
    this.broadcast(room);
    return {};
  }

  // ============================================================================
  // FORENSIC SETUP (ROUND 1 — 60s TIMER)
  // ============================================================================
  private scheduleAiForensicSetup(room: ServerRoom) {
    const t = setTimeout(async () => {
      if (room.phase !== 'FORENSIC_SETUP') return;
      const forensic = room.players.find((p) => p.token === room.forensicToken);
      if (
        !forensic ||
        !forensic.isBotControlled ||
        !room.solutionMeans ||
        !room.solutionEvidence
      ) {
        return;
      }

      const { placements, error } = await pickAiForensicBullets(
        room.solutionMeans,
        room.solutionEvidence,
        room.activeTiles
      );
      if (error) {
        this.pushMessage(room, {
          senderToken: null,
          senderName: 'AI Notice',
          text: `แจ้งเตือนระบบ AI: ${error}`,
          kind: 'ai_error',
        });
      }
      if (room.phase !== 'FORENSIC_SETUP') return;

      // Place bullets sequentially for tactile tabletop feel!
      const tileIds = room.activeTiles.map((tl) => tl.id);
      tileIds.forEach((tid, idx) => {
        const dropTimer = setTimeout(() => {
          if (room.phase !== 'FORENSIC_SETUP') return;
          const tile = room.activeTiles.find((tl) => tl.id === tid);
          if (tile) {
            tile.bulletIndex = placements[tid] ?? 0;
            this.emitSound(room.roomId, 'bullet');
            this.broadcast(room);
          }
          if (idx === tileIds.length - 1) {
            const doneTimer = setTimeout(() => {
              if (room.phase === 'FORENSIC_SETUP') {
                this.beginPreAnalysisReview(room);
              }
            }, 650);
            room.botTimers.push(doneTimer);
          }
        }, idx * 450);
        room.botTimers.push(dropTimer);
      });
    }, 1500);
    room.botTimers.push(t);
  }

  private autoCompleteForensicSetup(room: ServerRoom) {
    if (room.phase !== 'FORENSIC_SETUP') return;
    for (const tile of room.activeTiles) {
      if (tile.bulletIndex === null) {
        if (room.solutionMeans && room.solutionEvidence) {
          tile.bulletIndex = pickBestForensicBulletByKeywords(
            tile,
            room.solutionMeans,
            room.solutionEvidence
          );
        } else {
          tile.bulletIndex = 0;
        }
      }
    }
    this.beginPreAnalysisReview(room);
  }

  public updateForensicDraftBullet(
    roomId: string,
    playerToken: string,
    tileId: string,
    optionIndex: number
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'FORENSIC_SETUP') {
      return { error: 'ไม่อยู่ในช่วงวางกระสุนไม้เริ่มต้น' };
    }
    if (room.forensicToken !== playerToken) {
      return { error: 'เฉพาะนักนิติวิทยาศาสตร์เท่านั้นที่วางกระสุนไม้ได้' };
    }
    const tile = room.activeTiles.find((t) => t.id === tileId);
    if (!tile || optionIndex < 0 || optionIndex > 5) {
      return { error: 'ตำแหน่งไทล์ไม่ถูกต้อง' };
    }
    tile.bulletIndex = optionIndex;
    this.emitSound(room.roomId, 'bullet');
    this.broadcast(room);
    return {};
  }

  public confirmForensicSetup(
    roomId: string,
    playerToken: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'FORENSIC_SETUP') {
      return { error: 'ไม่อยู่ในช่วงวางเบาะแสเริ่มต้น' };
    }
    if (room.forensicToken !== playerToken) {
      return { error: 'เฉพาะนักนิติวิทยาศาสตร์เท่านั้นที่ยืนยันได้' };
    }
    if (room.activeTiles.some((t) => t.bulletIndex === null)) {
      return { error: 'กรุณาวางกระสุนไม้ให้ครบทั้ง 6 ไทล์ก่อนยืนยัน' };
    }
    this.beginPreAnalysisReview(room);
    return {};
  }

  // ============================================================================
  // PRE-ANALYSIS REVIEW PHASE (ALL ROUNDS 1, 2, 3 — 60s CONSULTATION & REVIEW)
  // ============================================================================
  private beginPreAnalysisReview(room: ServerRoom) {
    this.clearRoomTimers(room);
    room.phase = 'PRE_ANALYSIS_REVIEW';
    room.turnStage = null;
    room.players.forEach((p) => {
      p.isReady = false;
    });

    const isFirstRound = room.round === 1;
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: isFirstRound
        ? `ช่วงปรึกษาและตรวจสอบหลักฐาน รอบที่ ${room.round}/${room.maxRounds} (60 วินาที) — ทุกคนตรวจดูการ์ดบนโต๊ะเทียบกับเบาะแสชุดแรก พิมพ์แชทปรึกษากัน แล้วกด "ปรึกษา/ตรวจหลักฐานครบแล้ว"`
        : `ช่วงปรึกษาและตรวจสอบหลักฐาน รอบที่ ${room.round}/${room.maxRounds} (60 วินาที) — นิติเวชวางเบาะแสเพิ่มเติมแล้ว! ทุกคนตรวจดูการ์ดเทียบกับเบาะแสใหม่ พิมพ์แชทปรึกษากัน แล้วกด "ปรึกษา/ตรวจหลักฐานครบแล้ว"`,
      kind: 'system',
    });

    this.setPhaseTimer(room, 60, () => {
      if (room.phase === 'PRE_ANALYSIS_REVIEW') {
        this.pushMessage(room, {
          senderToken: null,
          senderName: 'ระบบ',
          text: `หมดเวลาปรึกษาและตรวจสอบหลักฐาน 1 นาที (รอบที่ ${room.round}/${room.maxRounds}) — เข้าสู่ช่วงวิเคราะห์ทีละคนทันที!`,
          kind: 'system',
        });
        this.beginInvestigationRound(room);
      }
    });

    this.emitSound(room.roomId, 'phase');
    this.broadcast(room);

    // Schedule 1–2 AI Bots (who still have their badge) to send brief consultation chat messages during review
    const scheduledRound = room.round;
    const reviewBots = room.players.filter(
      (p) => p.isBotControlled && p.role !== 'forensic' && p.hasBadge
    );
    const chatBotCount = Math.min(
      reviewBots.length,
      reviewBots.length >= 2 ? 2 : 1
    );
    const chattingBots = shuffle(reviewBots).slice(0, chatBotCount);
    const newestTile =
      room.activeTiles.find((t) => t.replacedInRound === room.round) ??
      room.activeTiles[0] ??
      null;
    const newestBulletLabel =
      newestTile && newestTile.bulletIndex !== null
        ? `${newestTile.title}: "${newestTile.options[newestTile.bulletIndex]}"`
        : 'เบาะแสชุดนี้';
    const causeTile = room.activeTiles.find((t) => t.kind === 'cause');
    const causeBulletLabel =
      causeTile && causeTile.bulletIndex !== null
        ? causeTile.options[causeTile.bulletIndex]
        : null;

    const roundOneSnippets = [
      `ลองเทียบ${causeBulletLabel ? `สาเหตุการตาย "${causeBulletLabel}"` : 'เบาะแสนิติเวช'}กับการ์ดอาวุธของทุกคนดูนะครับ น่าจะตัดตัวเลือกได้หลายใบเลย`,
      `ผมกำลังไล่เช็กการ์ดหลักฐานสีแดงเทียบกับ ${newestBulletLabel} อยู่ครับ ใครเห็นคู่ที่เข้าเค้าบอกกันได้เลย`,
    ];
    const laterRoundSnippets = [
      `เบาะแสใหม่รอบ ${room.round} (${newestBulletLabel}) ชัดขึ้นเยอะเลยครับ ลองเช็กการ์ดของคนที่เรายังสงสัยดูอีกรอบนะ`,
      `เห็น ${newestBulletLabel} แล้วเริ่มแคบลงแล้วครับ ขอดูการ์ดเพื่อนๆ แป๊บหนึ่งแล้วเดี๋ยวคุยตอนถึงคิววิเคราะห์กัน`,
    ];
    const snippets = isFirstRound ? roundOneSnippets : laterRoundSnippets;

    chattingBots.forEach((bot, idx) => {
      const chatDelayMs = 3000 + idx * 3200 + Math.floor(Math.random() * 1200);
      const chatTimer = setTimeout(() => {
        if (
          room.phase !== 'PRE_ANALYSIS_REVIEW' ||
          room.round !== scheduledRound ||
          !bot.isBotControlled
        ) {
          return;
        }
        this.pushMessage(room, {
          senderToken: bot.token,
          senderName: bot.nickname,
          text: snippets[idx % snippets.length],
          kind: 'chat',
        });
        this.emitSound(room.roomId, 'chat');
        this.broadcast(room);
      }, chatDelayMs);
      room.botTimers.push(chatTimer);
    });

    // Schedule AI Bots to mark ready automatically in 10–15 seconds
    reviewBots.forEach((bot) => {
      const delayMs = 10000 + Math.floor(Math.random() * 5000);
      const t = setTimeout(() => {
        if (
          room.phase !== 'PRE_ANALYSIS_REVIEW' ||
          room.round !== scheduledRound ||
          !bot.isBotControlled
        ) {
          return;
        }
        bot.isReady = true;
        this.broadcast(room);
        this.checkPreAnalysisAllReady(room);
      }, delayMs);
      room.botTimers.push(t);
    });
  }

  public toggleReviewReady(
    roomId: string,
    playerToken: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'PRE_ANALYSIS_REVIEW') {
      return { error: 'ไม่อยู่ในช่วงปรึกษาและตรวจสอบหลักฐานก่อนวิเคราะห์' };
    }
    const player = room.players.find((p) => p.token === playerToken);
    if (!player || player.isBot) return { error: 'ไม่พบผู้เล่น' };
    if (player.role === 'forensic') {
      return {
        error: 'นักนิติวิทยาศาสตร์กรุณาใช้ปุ่ม [ เข้าสู่ขั้นตอนวิเคราะห์เลย ]',
      };
    }
    if (!player.hasBadge) {
      return {
        error: 'คุณใช้สิทธิ์ชี้ตัวคนร้ายไปแล้ว ไม่มีสิทธิ์กดพร้อมวิเคราะห์ (ระบบจะข้ามคิวให้อัตโนมัติ)',
      };
    }

    player.isReady = !player.isReady;
    this.broadcast(room);
    this.checkPreAnalysisAllReady(room);
    return {};
  }

  public forensicStartAnalysis(
    roomId: string,
    playerToken: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'PRE_ANALYSIS_REVIEW') {
      return { error: 'ไม่อยู่ในช่วงตรวจสอบหลักฐานก่อนวิเคราะห์' };
    }
    if (room.forensicToken !== playerToken) {
      return { error: 'เฉพาะนักนิติวิทยาศาสตร์เท่านั้นที่กดเริ่มขั้นตอนนี้ได้' };
    }
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: 'นักนิติวิทยาศาสตร์กดเริ่มขั้นตอนวิเคราะห์แล้ว — เข้าสู่คิววิเคราะห์ทีละคนทันที!',
      kind: 'system',
    });
    this.beginInvestigationRound(room);
    return {};
  }

  private checkPreAnalysisAllReady(room: ServerRoom) {
    if (room.phase !== 'PRE_ANALYSIS_REVIEW') return;
    const reviewers = room.players.filter(
      (p) => p.role !== 'forensic' && p.hasBadge
    );
    if (reviewers.length === 0) {
      this.beginInvestigationRound(room);
      return;
    }
    if (reviewers.every((p) => p.isReady)) {
      this.pushMessage(room, {
        senderToken: null,
        senderName: 'ระบบ',
        text: 'ผู้เล่นที่ยังมีสิทธิ์วิเคราะห์กดพร้อมครบ 100% แล้ว — ตัดเข้าสู่ช่วงวิเคราะห์ทีละคนทันที!',
        kind: 'system',
      });
      this.beginInvestigationRound(room);
    }
  }

  // ============================================================================
  // INVESTIGATION PHASE (TURN-BY-TURN SPOTLIGHT + DECISION PROMPT + 30s SOLVE)
  // ============================================================================
  private beginInvestigationRound(room: ServerRoom) {
    this.clearRoomTimers(room);
    room.phase = 'INVESTIGATION';
    room.partialFeedbackUsedThisRound = false;
    room.pendingSolve = null;
    room.activeVerdict = null;
    room.players.forEach((p) => {
      p.isReady = false;
    });

    if (room.activeEvent?.effectCode === 'BLACKOUT_BRIEF') {
      const sceneTiles = room.activeTiles.filter((t) => t.kind === 'scene');
      if (sceneTiles.length > 0) {
        const pick = sceneTiles[Math.floor(Math.random() * sceneTiles.length)];
        pick.isHiddenTemporarily = true;
        room.blackoutTimer = setTimeout(() => {
          pick.isHiddenTemporarily = false;
          this.broadcast(room);
        }, 15000);
      }
    }

    // Build turn-by-turn speaker queue (ONLY non-Forensic players who still hold their badge)
    const queue = room.players
      .filter((p) => p.role !== 'forensic' && p.hasBadge)
      .map((p) => p.token);
    room.analysisQueue = queue;
    room.currentSpeakerIndex = 0;

    // Rate-limit protection: select active AI bots per round (only those with badge),
    // while guaranteeing every badge-holding Investigator/Witness bot gets a turn in Round 3
    const eligibleBots = room.players.filter(
      (p) => p.isBotControlled && p.role !== 'forensic' && p.hasBadge
    );
    const mustIncludeTokens =
      room.round >= room.maxRounds
        ? eligibleBots
            .filter(
              (b) =>
                b.hasBadge &&
                (b.role === 'investigator' || b.role === 'witness')
            )
            .map((b) => b.token)
        : [];
    const botSpeakCount = Math.min(
      eligibleBots.length,
      Math.max(mustIncludeTokens.length, Math.floor(Math.random() * 3) + 3)
    );
    const selectedTokens = new Set<string>(mustIncludeTokens);
    for (const b of shuffle(eligibleBots)) {
      if (selectedTokens.size >= botSpeakCount) break;
      selectedTokens.add(b.token);
    }
    room.roundSpeakingBotTokens = selectedTokens;

    const perPlayerSec = this.getEffectiveAnalysisSec(room);
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `เปิดช่วงวิเคราะห์ รอบที่ ${room.round}/${room.maxRounds} (คิวละ ${perPlayerSec} วินาที) — ทุกคนจะผลัดกันวิเคราะห์ทีละคนตามลำดับ`,
      kind: 'system',
    });

    this.startSpeakerTurn(room);
  }

  private getEffectiveAnalysisSec(room: ServerRoom): number {
    let sec: number = room.settings.analysisTimeSec || 60;
    if (room.activeEvent?.effectCode === 'URGENT_TIMER') {
      sec = Math.min(sec, 45);
    }
    return sec;
  }

  private startSpeakerTurn(room: ServerRoom) {
    if (room.phase !== 'INVESTIGATION') return;
    this.clearTurnTimers(room);

    if (room.currentSpeakerIndex >= room.analysisQueue.length) {
      this.endInvestigationRound(room);
      return;
    }

    const speakerToken = room.analysisQueue[room.currentSpeakerIndex];
    const speaker = room.players.find((p) => p.token === speakerToken);
    if (!speaker || !speaker.hasBadge) {
      room.currentSpeakerIndex += 1;
      this.startSpeakerTurn(room);
      return;
    }

    const durationSec = this.getEffectiveAnalysisSec(room);
    room.turnStage = 'SPEAKING';
    room.spotlightNonce += 1;

    this.pushMessage(room, {
      senderToken: null,
      senderName: 'คิววิเคราะห์',
      text: `กำลังถึงคิววิเคราะห์ของ: ${speaker.nickname} (คิวที่ ${room.currentSpeakerIndex + 1}/${room.analysisQueue.length} · ${durationSec} วินาที)`,
      kind: 'system',
    });

    this.setPhaseTimer(room, durationSec, () => {
      if (room.phase !== 'INVESTIGATION' || room.turnStage !== 'SPEAKING') {
        return;
      }
      if (!speaker.isBotControlled) {
        this.openSpeakerDecisionPrompt(room);
      } else {
        this.advanceToNextSpeaker(room);
      }
    });

    this.emitSound(room.roomId, 'phase');
    this.broadcast(room);

    if (speaker.isBotControlled) {
      this.scheduleCurrentSpeakerBotTurn(room, speaker);
    }
  }

  private scheduleCurrentSpeakerBotTurn(room: ServerRoom, bot: ServerPlayer) {
    const scheduledRound = room.round;
    const scheduledIndex = room.currentSpeakerIndex;
    const shouldCallLlm = room.roundSpeakingBotTokens.has(bot.token);
    const delayMs = shouldCallLlm
      ? 3500 + Math.floor(Math.random() * 900)
      : 1600;

    const timer = setTimeout(async () => {
      if (
        room.phase !== 'INVESTIGATION' ||
        room.round !== scheduledRound ||
        room.currentSpeakerIndex !== scheduledIndex ||
        room.turnStage !== 'SPEAKING' ||
        !bot.isBotControlled
      ) {
        return;
      }

      if (shouldCallLlm) {
        const triggeredSolve = await this.executeBotSpeech(room, bot);
        if (triggeredSolve) {
          return;
        }
        const postDelay = setTimeout(() => {
          if (
            room.phase === 'INVESTIGATION' &&
            room.round === scheduledRound &&
            room.currentSpeakerIndex === scheduledIndex &&
            room.turnStage === 'SPEAKING' &&
            !room.pendingSolve &&
            !room.activeVerdict
          ) {
            this.advanceToNextSpeaker(room);
          }
        }, 1600);
        room.botTimers.push(postDelay);
      } else {
        this.pushMessage(room, {
          senderToken: null,
          senderName: 'คิววิเคราะห์',
          text: `${bot.nickname} ขอฟังข้อมูลเพิ่มเติมและส่งคิวให้คนถัดไป`,
          kind: 'system',
        });
        this.advanceToNextSpeaker(room);
      }
    }, delayMs);

    room.botTimers.push(timer);
  }

  public finishSpeakerTurn(
    roomId: string,
    playerToken: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'INVESTIGATION') {
      return { error: 'ไม่อยู่ในช่วงวิเคราะห์คดี' };
    }
    if (room.turnStage !== 'SPEAKING') {
      return { error: 'ไม่สามารถจบตาวิเคราะห์ได้ในขณะนี้' };
    }
    if (this.getCurrentSpeakerToken(room) !== playerToken) {
      return { error: 'ยังไม่ถึงคิววิเคราะห์ของคุณ' };
    }
    this.openSpeakerDecisionPrompt(room);
    return {};
  }

  private openSpeakerDecisionPrompt(room: ServerRoom) {
    if (room.phase !== 'INVESTIGATION') return;
    this.clearTurnTimers(room);

    const speakerToken = this.getCurrentSpeakerToken(room);
    const speaker = room.players.find((p) => p.token === speakerToken);
    // If speaker is AI/offline OR already spent their Police Badge (guessed wrong), skip decision prompt immediately!
    if (!speaker || speaker.isBotControlled || !speaker.hasBadge) {
      if (speaker && !speaker.isBotControlled && !speaker.hasBadge) {
        this.pushMessage(room, {
          senderToken: null,
          senderName: 'คิววิเคราะห์',
          text: `${speaker.nickname} จบคิววิเคราะห์แล้ว (ใช้สิทธิ์ชี้ตัวไปแล้ว) — ข้ามไปยังผู้เล่นถัดไปทันที`,
          kind: 'system',
        });
      }
      this.advanceToNextSpeaker(room);
      return;
    }

    room.turnStage = 'DECISION_PROMPT';
    // 20-second safety timeout so an AFK player never freezes the room
    this.setPhaseTimer(room, 20, () => {
      if (
        room.phase === 'INVESTIGATION' &&
        room.turnStage === 'DECISION_PROMPT' &&
        this.getCurrentSpeakerToken(room) === speaker.token
      ) {
        this.pushMessage(room, {
          senderToken: null,
          senderName: 'ระบบ',
          text: `${speaker.nickname} ไม่ได้เลือกภายในเวลาที่กำหนด — ส่งคิวให้ผู้เล่นถัดไป`,
          kind: 'system',
        });
        this.advanceToNextSpeaker(room);
      }
    });

    this.broadcast(room);
  }

  public submitSpeakerDecision(
    roomId: string,
    playerToken: string,
    action: 'skip' | 'solve'
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'INVESTIGATION') {
      return { error: 'ไม่อยู่ในช่วงวิเคราะห์คดี' };
    }
    if (room.turnStage !== 'DECISION_PROMPT') {
      return { error: 'ไม่อยู่ในขั้นตอนตัดสินใจหลังวิเคราะห์' };
    }
    if (this.getCurrentSpeakerToken(room) !== playerToken) {
      return { error: 'ไม่ใช่คิวการตัดสินใจของคุณ' };
    }
    const speaker = room.players.find((p) => p.token === playerToken);
    if (!speaker) return { error: 'ไม่พบข้อมูลผู้เล่น' };

    if (action === 'skip') {
      this.pushMessage(room, {
        senderToken: null,
        senderName: 'คิววิเคราะห์',
        text: `${speaker.nickname} เลือกข้ามการชี้ตัวในรอบนี้ — ส่งคิวให้คนถัดไป`,
        kind: 'system',
      });
      this.advanceToNextSpeaker(room);
      return {};
    }

    if (!speaker.hasBadge) {
      return { error: 'คุณใช้ตราตำรวจของคุณไปแล้วในเกมนี้ (ไม่สามารถชี้ตัวได้อีก)' };
    }

    this.clearTurnTimers(room);
    room.turnStage = 'SOLVE_PICKING';
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ชี้ตัวคนร้าย',
      text: `${speaker.nickname} ขอใช้สิทธิ์ชี้ตัวคนร้าย! กรุณาเลือก [ผู้ต้องสงสัย + อาวุธ + หลักฐาน] ภายใน 30 วินาที`,
      kind: 'solve',
    });

    this.setPhaseTimer(room, 30, () => this.handleSolvePickingTimeout(room));
    this.emitSound(room.roomId, 'phase');
    this.broadcast(room);
    return {};
  }

  public cancelSolvePicking(
    roomId: string,
    playerToken: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'INVESTIGATION') {
      return { error: 'ไม่อยู่ในช่วงวิเคราะห์คดี' };
    }
    if (room.turnStage !== 'SOLVE_PICKING') {
      return { error: 'ไม่ได้อยู่ในขั้นตอนเลือกหลักฐานชี้ตัว' };
    }
    if (this.getCurrentSpeakerToken(room) !== playerToken) {
      return { error: 'ไม่ใช่คิวของคุณ' };
    }
    const speaker = room.players.find((p) => p.token === playerToken);
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `${speaker?.nickname ?? 'ผู้เล่น'} ยกเลิกการชี้ตัว (สละสิทธิ์ในรอบนี้โดยไม่เสียตราตำรวจ) — ส่งคิวให้คนถัดไป`,
      kind: 'system',
    });
    this.advanceToNextSpeaker(room);
    return {};
  }

  private handleSolvePickingTimeout(room: ServerRoom) {
    if (room.phase !== 'INVESTIGATION' || room.turnStage !== 'SOLVE_PICKING') {
      return;
    }
    const speakerToken = this.getCurrentSpeakerToken(room);
    const speaker = room.players.find((p) => p.token === speakerToken);
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `หมดเวลา 30 วินาที! ${speaker?.nickname ?? 'ผู้เล่น'} สละสิทธิ์การชี้ตัวในรอบนี้ — ส่งคิวให้คนถัดไป`,
      kind: 'system',
    });
    this.advanceToNextSpeaker(room);
  }

  private advanceToNextSpeaker(room: ServerRoom) {
    if (room.phase !== 'INVESTIGATION') return;
    this.clearTurnTimers(room);
    room.currentSpeakerIndex += 1;
    this.startSpeakerTurn(room);
  }

  private async executeBotSpeech(
    room: ServerRoom,
    bot: ServerPlayer
  ): Promise<boolean> {
    if (room.phase !== 'INVESTIGATION') return false;
    if (!bot.personality || !bot.role || bot.role === 'forensic') return false;

    room.typingBotName = bot.nickname;
    this.broadcast(room);

    const compactPlayers: CompactPlayerSummary[] = room.players.map((p) => ({
      token: p.token,
      nickname: p.nickname,
      isForensic: p.role === 'forensic',
      hasBadge: p.hasBadge,
      means: p.meansCards.map((c) => c.name),
      evidence: p.evidenceCards.map((c) => c.name),
    }));

    const murderer = room.players.find((p) => p.token === room.murdererToken);
    const witnessSuspects = room.players
      .filter(
        (p) =>
          p.token === room.murdererToken ||
          room.accompliceTokens.includes(p.token)
      )
      .map((p) => p.nickname);

    const decision = await generateBotDiscussionTurn({
      botNickname: bot.nickname,
      personality: bot.personality,
      role: bot.role,
      round: room.round,
      hasBadge: bot.hasBadge,
      tiles: room.activeTiles,
      players: compactPlayers,
      recentChat: room.chat,
      solveAttempts: room.solveAttempts,
      secretInfo: {
        murdererName: murderer?.nickname,
        solutionMeans: room.solutionMeans?.name,
        solutionEvidence: room.solutionEvidence?.name,
        witnessSuspectNames: witnessSuspects,
      },
    });

    if (room.typingBotName === bot.nickname) {
      room.typingBotName = null;
    }

    if (room.phase !== 'INVESTIGATION') {
      this.broadcast(room);
      return false;
    }

    const canBotSolve =
      bot.hasBadge && (bot.role === 'investigator' || bot.role === 'witness');
    const isFinalRound = room.round >= room.maxRounds;

    if (decision.error && !decision.chatMessage && !(canBotSolve && isFinalRound)) {
      const alreadyNotified = room.chat
        .slice(-5)
        .some((m) => m.kind === 'ai_error');
      if (!alreadyNotified) {
        this.pushMessage(room, {
          senderToken: null,
          senderName: 'AI System',
          text: decision.error,
          kind: 'ai_error',
        });
      }
      this.broadcast(room);
      return false;
    }

    if (decision.chatMessage) {
      this.pushMessage(room, {
        senderToken: bot.token,
        senderName: bot.nickname,
        text: decision.chatMessage,
        kind: 'chat',
        isBot: bot.isBot,
        isAiTakeover: !bot.isBot && bot.isBotControlled,
      });
      this.emitSound(room.roomId, 'chat');
      this.broadcast(room);
    }

    // Resolve AI Solve Attempt (Round 2 confident OR Round 3 mandatory last-chance)
    if (canBotSolve && room.round >= 2) {
      const normalizeLabel = (s: string) =>
        s
          .trim()
          .replace(/^["'“”‘’(\[]+|["'“”‘’)\]]+$/g, '')
          .replace(/^(คุณ|พี่|น้อง|นาย|นางสาว)\s*/i, '')
          .replace(/\s*\(.*?\)\s*/g, '')
          .replace(/\s+/g, '')
          .toLowerCase();

      const findByFuzzyName = <T,>(
        items: T[],
        getName: (item: T) => string,
        rawQuery: string | undefined
      ): T | undefined => {
        if (!rawQuery?.trim()) return undefined;
        const q = normalizeLabel(rawQuery);
        if (!q) return undefined;
        return (
          items.find((it) => normalizeLabel(getName(it)) === q) ??
          items.find((it) => {
            const target = normalizeLabel(getName(it));
            return target.includes(q) || q.includes(target);
          })
        );
      };

      const alreadyTried = (sToken: string, mId: string, eId: string) =>
        room.solveAttempts.some(
          (a) =>
            a.suspectToken === sToken &&
            a.meansCard.id === mId &&
            a.evidenceCard.id === eId
        );

      const candidatePlayers = room.players.filter(
        (p) => p.role !== 'forensic' && p.token !== bot.token
      );

      let chosenSolve: {
        suspectToken: string;
        suspectNickname: string;
        meansId: string;
        meansName: string;
        evidenceId: string;
        evidenceName: string;
      } | null = null;

      if (decision.wantToSolve) {
        const suspect = findByFuzzyName(
          candidatePlayers,
          (p) => p.nickname,
          decision.wantToSolve.suspectNickname
        );
        if (suspect) {
          const mCard = findByFuzzyName(
            suspect.meansCards,
            (c) => c.name,
            decision.wantToSolve.meansName
          );
          const eCard = findByFuzzyName(
            suspect.evidenceCards,
            (c) => c.name,
            decision.wantToSolve.evidenceName
          );
          if (mCard && eCard && !alreadyTried(suspect.token, mCard.id, eCard.id)) {
            chosenSolve = {
              suspectToken: suspect.token,
              suspectNickname: suspect.nickname,
              meansId: mCard.id,
              meansName: mCard.name,
              evidenceId: eCard.id,
              evidenceName: eCard.name,
            };
          } else {
            // Suspect matched, pick their strongest unsolved pair against the Forensic board
            const fallbackForSuspect = pickBestDeductionSolve({
              botToken: bot.token,
              role: bot.role,
              activeTiles: room.activeTiles,
              candidates: candidatePlayers,
              solveAttempts: room.solveAttempts,
              preferredSuspectToken: suspect.token,
            });
            if (fallbackForSuspect) {
              chosenSolve = {
                suspectToken: fallbackForSuspect.suspectToken,
                suspectNickname: fallbackForSuspect.suspectNickname,
                meansId: fallbackForSuspect.meansCard.id,
                meansName: fallbackForSuspect.meansCard.name,
                evidenceId: fallbackForSuspect.evidenceCard.id,
                evidenceName: fallbackForSuspect.evidenceCard.name,
              };
            }
          }
        }
      }

      // Final round (Round 3) safety net: never let an Investigator/Witness end the game with an unused Badge!
      if (!chosenSolve && isFinalRound) {
        const witnessSuspectTokens =
          bot.role === 'witness'
            ? [
                ...(room.murdererToken ? [room.murdererToken] : []),
                ...room.accompliceTokens,
              ]
            : [];
        const bestDeduction = pickBestDeductionSolve({
          botToken: bot.token,
          role: bot.role,
          activeTiles: room.activeTiles,
          candidates: candidatePlayers,
          solveAttempts: room.solveAttempts,
          witnessSuspectTokens,
        });
        if (bestDeduction) {
          chosenSolve = {
            suspectToken: bestDeduction.suspectToken,
            suspectNickname: bestDeduction.suspectNickname,
            meansId: bestDeduction.meansCard.id,
            meansName: bestDeduction.meansCard.name,
            evidenceId: bestDeduction.evidenceCard.id,
            evidenceName: bestDeduction.evidenceCard.name,
          };
          if (!decision.chatMessage) {
            this.pushMessage(room, {
              senderToken: bot.token,
              senderName: bot.nickname,
              text: `รอบสุดท้ายแล้วต้องวัดใจ! จากเบาะแสบนกระดานขอชี้ตัว ${bestDeduction.suspectNickname} ใช้ "${bestDeduction.meansCard.name}" กับหลักฐาน "${bestDeduction.evidenceCard.name}" เลยแล้วกัน!`,
              kind: 'chat',
              isBot: bot.isBot,
              isAiTakeover: !bot.isBot && bot.isBotControlled,
            });
            this.emitSound(room.roomId, 'chat');
            this.broadcast(room);
          }
        }
      }

      if (chosenSolve) {
        const target = chosenSolve;
        const solveDelay = setTimeout(() => {
          if (room.phase === 'INVESTIGATION' && bot.hasBadge) {
            this.submitSolveAttempt(
              room.roomId,
              bot.token,
              target.suspectToken,
              target.meansId,
              target.evidenceId
            );
          }
        }, 1500);
        room.botTimers.push(solveDelay);
        return true;
      }
    }

    return false;
  }

  public submitChatMessage(
    roomId: string,
    playerToken: string,
    textRaw: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'ไม่พบห้อง' };
    const player = room.players.find((p) => p.token === playerToken);
    if (!player) return { error: 'ไม่พบข้อมูลผู้เล่น' };

    const text = textRaw.trim().slice(0, 260);
    if (!text) return {};

    // Authentic Board Game Rule: Forensic Scientist CANNOT talk during Investigation / Review
    if (
      player.role === 'forensic' &&
      (room.phase === 'INVESTIGATION' ||
        room.phase === 'PRE_ANALYSIS_REVIEW' ||
        room.phase === 'FORENSIC_SETUP' ||
        room.phase === 'FORENSIC_REPLACE' ||
        room.phase === 'WITNESS_HUNT')
    ) {
      return {
        error:
          'นักนิติวิทยาศาสตร์ไม่สามารถสนทนาได้ระหว่างสืบสวน (สื่อสารผ่านกระสุนไม้เท่านั้น)',
      };
    }

    this.pushMessage(room, {
      senderToken: player.token,
      senderName: player.nickname,
      text,
      kind: 'chat',
      isBot: false,
    });
    this.emitSound(room.roomId, 'chat');
    this.broadcast(room);

    // Rate-limited reactive reply ONLY if a human explicitly mentions a bot by name during a human's SPEAKING turn
    const now = Date.now();
    const currentSpeaker = room.players.find(
      (p) => p.token === this.getCurrentSpeakerToken(room)
    );
    if (
      room.phase === 'INVESTIGATION' &&
      room.turnStage === 'SPEAKING' &&
      currentSpeaker &&
      !currentSpeaker.isBotControlled &&
      now - room.lastReactiveAiAt > 12000 &&
      !room.typingBotName
    ) {
      const bots = room.players.filter(
        (p) => p.isBotControlled && p.role !== 'forensic'
      );
      const mentioned = bots.find((b) => text.includes(b.nickname));
      if (mentioned) {
        room.lastReactiveAiAt = now;
        const currentRound = room.round;
        const currentIdx = room.currentSpeakerIndex;
        const t = setTimeout(() => {
          if (
            room.phase === 'INVESTIGATION' &&
            room.round === currentRound &&
            room.currentSpeakerIndex === currentIdx &&
            room.turnStage === 'SPEAKING' &&
            mentioned.isBotControlled &&
            !room.typingBotName
          ) {
            void this.executeBotSpeech(room, mentioned);
          }
        }, 3500);
        room.botTimers.push(t);
      }
    }

    return {};
  }

  public toggleReady(roomId: string, playerToken: string): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'INVESTIGATION') {
      return { error: 'ข้ามเวลาได้เฉพาะช่วงอภิปรายเท่านั้น' };
    }
    const player = room.players.find((p) => p.token === playerToken);
    if (!player || player.isBot) return { error: 'ไม่พบผู้เล่น' };
    if (player.role !== 'forensic' && !player.hasBadge) {
      return { error: 'คุณใช้สิทธิ์ชี้ตัวไปแล้ว ระบบข้ามคิววิเคราะห์ให้อัตโนมัติ' };
    }

    player.isReady = !player.isReady;
    this.broadcast(room);
    this.checkAllHumansReady(room);
    return {};
  }

  private checkAllHumansReady(room: ServerRoom) {
    if (room.phase !== 'INVESTIGATION') return;
    if (room.pendingSolve || room.activeVerdict) return;
    const activeHumans = room.players.filter(
      (p) =>
        !p.isBot &&
        p.connected &&
        !p.isBotControlled &&
        (p.role === 'forensic' || p.hasBadge)
    );
    if (activeHumans.length === 0) return;
    if (activeHumans.every((p) => p.isReady)) {
      this.pushMessage(room, {
        senderToken: null,
        senderName: 'ระบบ',
        text: 'ผู้เล่นทุกคนยืนยันข้ามรอบแล้ว — ดำเนินการเข้าสู่ขั้นตอนถัดไปทันที',
        kind: 'system',
      });
      this.endInvestigationRound(room);
    }
  }

  private endInvestigationRound(room: ServerRoom) {
    if (room.phase !== 'INVESTIGATION') return;
    this.clearRoomTimers(room);
    room.analysisQueue = [];
    room.currentSpeakerIndex = 0;
    room.turnStage = null;

    // Clear any temporary blackout hide
    room.activeTiles.forEach((t) => {
      t.isHiddenTemporarily = false;
    });

    if (room.round >= room.maxRounds) {
      this.finishGame(
        room,
        'murderer',
        'ครบ 3 รอบการสืบสวนแล้วยังไม่มีใครไขคดีได้ถูกต้อง — ฆาตกรหลบหนีลอยนวล!'
      );
      return;
    }

    // Advance to Forensic Replace Phase (Round 2 or 3)
    room.round += 1;
    room.phase = 'FORENSIC_REPLACE';
    room.activeEvent = null;

    // Draw Event Tile if enabled
    if (room.settings.useEventTiles && room.remainingEventDeck.length > 0) {
      const drawnEvent = room.remainingEventDeck.shift()!;
      room.activeEvent = drawnEvent;
      this.pushMessage(room, {
        senderToken: null,
        senderName: 'ไทล์อีเว้นพิเศษ',
        text: `เปิดใช้งานอีเว้น "${drawnEvent.title}": ${drawnEvent.effectDescription}`,
        kind: 'event',
      });
    }

    const nextTile = room.remainingSceneDeck.shift() ?? null;
    room.pendingReplacementTile = nextTile;

    const forensic = room.players.find((p) => p.token === room.forensicToken);
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `เริ่มรอบที่ ${room.round}/${room.maxRounds} — นักนิติวิทยาศาสตร์ (${forensic?.nickname ?? ''}) มีเวลา 60 วินาที (1 นาที) ในการวางเบาะแสเพิ่มเติม...`,
      kind: 'system',
    });

    this.setPhaseTimer(room, 60, () => this.autoCompleteForensicReplace(room));
    this.emitSound(room.roomId, 'phase');
    this.broadcast(room);

    if (forensic && forensic.isBotControlled) {
      this.scheduleAiForensicReplace(room);
    }
  }

  // ============================================================================
  // FORENSIC REPLACE (ROUND 2 & 3)
  // ============================================================================
  private scheduleAiForensicReplace(room: ServerRoom) {
    const t = setTimeout(async () => {
      if (room.phase !== 'FORENSIC_REPLACE') return;
      const forensic = room.players.find((p) => p.token === room.forensicToken);
      if (
        !forensic ||
        !forensic.isBotControlled ||
        !room.solutionMeans ||
        !room.solutionEvidence ||
        !room.pendingReplacementTile
      ) {
        return;
      }

      const pick = await pickAiForensicReplace(
        room.solutionMeans,
        room.solutionEvidence,
        room.activeTiles,
        room.pendingReplacementTile
      );

      if (room.phase !== 'FORENSIC_REPLACE') return;
      this.submitForensicReplace(
        room.roomId,
        forensic.token,
        pick.replaceTileId,
        pick.newBulletIndex
      );
    }, 2400);
    room.botTimers.push(t);
  }

  private autoCompleteForensicReplace(room: ServerRoom) {
    if (room.phase !== 'FORENSIC_REPLACE') return;
    const replaceable = room.activeTiles.filter((t) => t.kind === 'scene');
    if (
      replaceable.length > 0 &&
      room.forensicToken &&
      room.pendingReplacementTile &&
      room.solutionMeans &&
      room.solutionEvidence
    ) {
      const best = pickBestForensicReplaceByKeywords(
        room.activeTiles,
        room.pendingReplacementTile,
        room.solutionMeans,
        room.solutionEvidence
      );
      this.submitForensicReplace(
        room.roomId,
        room.forensicToken,
        best.replaceTileId,
        best.newBulletIndex
      );
    } else {
      this.beginPreAnalysisReview(room);
    }
  }

  public submitForensicReplace(
    roomId: string,
    playerToken: string,
    replaceTileId: string | null,
    newBulletIndex: number,
    extraAction?: { tileId: string; optionIndex: number }
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'FORENSIC_REPLACE') {
      return { error: 'ไม่อยู่ในช่วงเปลี่ยนไทล์จุดเกิดเหตุ' };
    }
    if (room.forensicToken !== playerToken) {
      return { error: 'เฉพาะนักนิติวิทยาศาสตร์เท่านั้นที่เปลี่ยนไทล์ได้' };
    }
    if (!room.pendingReplacementTile) {
      this.beginPreAnalysisReview(room);
      return {};
    }
    if (newBulletIndex < 0 || newBulletIndex > 5) {
      return { error: 'ตำแหน่งกระสุนไม้ไม่ถูกต้อง' };
    }

    const newTile: ActiveSceneTile = {
      ...room.pendingReplacementTile,
      bulletIndex: newBulletIndex,
      replacedInRound: room.round,
    };

    if (room.activeEvent?.effectCode === 'EXTRA_SCENE_TILE') {
      // Event: Add as 7th tile without replacing
      room.activeTiles.push(newTile);
    } else {
      const idx = room.activeTiles.findIndex(
        (t) => t.id === replaceTileId && t.kind === 'scene'
      );
      if (idx === -1) {
        return {
          error:
            'กรุณาเลือกไทล์จุดเกิดเหตุเก่า 1 ใบ (ยกเว้นสาเหตุการตายและสถานที่เกิดเหตุ) เพื่อเปลี่ยนออก',
        };
      }
      room.activeTiles[idx] = newTile;
    }

    // Apply optional EXTRA_BULLET or MOVE_BULLET event
    if (
      extraAction &&
      extraAction.optionIndex >= 0 &&
      extraAction.optionIndex <= 5
    ) {
      const targetTile = room.activeTiles.find(
        (t) => t.id === extraAction.tileId
      );
      if (targetTile) {
        if (room.activeEvent?.effectCode === 'EXTRA_BULLET') {
          targetTile.extraBulletIndex = extraAction.optionIndex;
        } else if (room.activeEvent?.effectCode === 'MOVE_BULLET') {
          targetTile.bulletIndex = extraAction.optionIndex;
        }
      }
    }

    room.pendingReplacementTile = null;
    this.emitSound(room.roomId, 'bullet');
    this.beginPreAnalysisReview(room);
    return {};
  }

  // ============================================================================
  // SOLVE ATTEMPT (SPEND POLICE BADGE) -> FORENSIC [ ใช่ / ไม่ใช่ ] VERDICT
  // ============================================================================
  public submitSolveAttempt(
    roomId: string,
    guesserToken: string,
    suspectToken: string,
    meansId: string,
    evidenceId: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'INVESTIGATION') {
      return { error: 'สามารถใช้ตราตำรวจไขคดีได้เฉพาะช่วงอภิปรายเท่านั้น' };
    }
    if (room.pendingSolve || room.activeVerdict) {
      return { error: 'กำลังรอผลตัดสินคำให้การก่อนหน้าอยู่ กรุณารอสักครู่' };
    }
    const guesser = room.players.find((p) => p.token === guesserToken);
    if (!guesser || guesser.role === 'forensic') {
      return { error: 'นักนิติวิทยาศาสตร์ไม่สามารถใช้ตราตำรวจได้' };
    }
    if (!guesser.hasBadge) {
      return { error: 'คุณใช้ตราตำรวจของคุณไปแล้วในเกมนี้' };
    }

    const suspect = room.players.find(
      (p) => p.token === suspectToken && p.role !== 'forensic'
    );
    if (!suspect) return { error: 'ไม่พบผู้ต้องสงสัยที่เลือก' };

    const meansCard = suspect.meansCards.find((c) => c.id === meansId);
    const evidenceCard = suspect.evidenceCards.find((c) => c.id === evidenceId);
    if (!meansCard || !evidenceCard) {
      return { error: 'ไพ่ที่ระบุไม่อยู่บนโต๊ะของผู้ต้องสงสัยคนนี้' };
    }

    // Spend Police Badge immediately
    guesser.hasBadge = false;

    const isExactMatch =
      suspect.token === room.murdererToken &&
      meansCard.id === room.solutionMeans?.id &&
      evidenceCard.id === room.solutionEvidence?.id;

    // Pause speaker turn timer while Forensic Scientist judges [ ใช่ ] / [ ไม่ใช่ ]
    if (room.timerEndsAt) {
      room.pausedTimerRemainingMs = Math.max(
        5000,
        room.timerEndsAt - Date.now()
      );
    }
    this.clearTurnTimers(room);
    room.turnStage = 'WAITING_VERDICT';

    room.pendingSolve = {
      id: makeChatId(),
      round: room.round,
      guesserToken: guesser.token,
      guesserName: guesser.nickname,
      suspectToken: suspect.token,
      suspectName: suspect.nickname,
      meansCard,
      evidenceCard,
      isActuallyCorrect: isExactMatch,
    };

    const forensic = room.players.find((p) => p.token === room.forensicToken);
    this.pushMessage(room, {
      senderToken: guesser.token,
      senderName: guesser.nickname,
      text: `ยื่นตราตำรวจชี้ตัว "${suspect.nickname}" ([${meansCard.name}] + [${evidenceCard.name}]) — รอนิติเวช (${forensic?.nickname ?? ''}) ตัดสิน [ใช่ / ไม่ใช่]...`,
      kind: 'solve',
    });

    // Safety timeout (20s) so human AFK Forensic never freezes the room
    this.setPhaseTimer(room, 20, () => {
      if (room.pendingSolve && room.forensicToken) {
        this.submitForensicVerdict(
          room.roomId,
          room.forensicToken,
          room.pendingSolve.isActuallyCorrect ? 'yes' : 'no'
        );
      }
    });

    this.emitSound(room.roomId, 'phase');
    this.broadcast(room);

    if (forensic && forensic.isBotControlled) {
      this.scheduleAiForensicVerdict(room);
    }

    return {};
  }

  private scheduleAiForensicVerdict(room: ServerRoom) {
    const t = setTimeout(() => {
      if (!room.pendingSolve || !room.forensicToken) return;
      const forensic = room.players.find((p) => p.token === room.forensicToken);
      if (!forensic || !forensic.isBotControlled) return;
      this.submitForensicVerdict(
        room.roomId,
        forensic.token,
        room.pendingSolve.isActuallyCorrect ? 'yes' : 'no'
      );
    }, 2200);
    room.botTimers.push(t);
  }

  public submitForensicVerdict(
    roomId: string,
    playerToken: string,
    verdict: 'yes' | 'no'
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || !room.pendingSolve) {
      return { error: 'ไม่มีคำให้การที่รอตัดสินในขณะนี้' };
    }
    // Strictly Forensic Scientist ONLY (Accomplice can NEVER press this!)
    if (room.forensicToken !== playerToken) {
      return { error: 'เฉพาะนักนิติวิทยาศาสตร์ (Forensic Scientist) เท่านั้นที่กดตัดสินได้' };
    }

    const pending = room.pendingSolve;
    const expected: 'yes' | 'no' = pending.isActuallyCorrect ? 'yes' : 'no';
    if (verdict !== expected) {
      return {
        error:
          expected === 'yes'
            ? 'คำตอบตรงกับเฉลยทั้งหมด! กรุณากดปุ่ม [ ใช่ (ถูกต้อง) ] ตามความจริง'
            : 'คำตอบยังไม่ตรงกับเฉลยทั้งหมด! กรุณากดปุ่ม [ ไม่ใช่ (ผิด) ] ตามความจริง',
      };
    }

    if (room.phaseTimeout) {
      clearTimeout(room.phaseTimeout);
      room.phaseTimeout = null;
    }

    room.pendingSolve = null;

    const attempt: SolveAttempt = {
      id: pending.id,
      round: pending.round,
      guesserToken: pending.guesserToken,
      guesserName: pending.guesserName,
      suspectToken: pending.suspectToken,
      suspectName: pending.suspectName,
      meansCard: pending.meansCard,
      evidenceCard: pending.evidenceCard,
      correct: verdict === 'yes',
      timestamp: Date.now(),
    };
    room.solveAttempts.push(attempt);

    // Broadcast full-screen [ ใช่! ] or [ ไม่ใช่! ] animation to EVERYONE in the room
    room.activeVerdict = {
      id: pending.id,
      verdict,
      guesserName: pending.guesserName,
      suspectName: pending.suspectName,
      meansName: pending.meansCard.name,
      evidenceName: pending.evidenceCard.name,
      createdAt: Date.now(),
    };

    if (verdict === 'yes') {
      this.emitSound(room.roomId, 'verdict_yes');
      this.pushMessage(room, {
        senderToken: null,
        senderName: 'นิติเวชตัดสิน',
        text: `ใช่! (ถูกต้อง) — ${pending.guesserName} ชนะ! หาตัวฆาตกร (${pending.suspectName}) พร้อม [${pending.meansCard.name}] + [${pending.evidenceCard.name}] เจอแล้ว!`,
        kind: 'solve',
      });
      this.broadcast(room);

      const t = setTimeout(() => {
        room.activeVerdict = null;
        if (room.witnessToken) {
          this.beginWitnessHunt(room, pending.suspectName);
        } else {
          this.finishGame(
            room,
            'investigators',
            `${pending.guesserName} ไขคดีปริศนาได้ถูกต้องสมบูรณ์! จับกุมฆาตกร ${pending.suspectName} ได้สำเร็จ`
          );
        }
      }, 3600);
      room.botTimers.push(t);
      return {};
    }

    // Verdict === 'no' (STRICT: Do NOT hint which card was wrong!)
    this.emitSound(room.roomId, 'verdict_no');
    this.pushMessage(room, {
      senderToken: null,
      senderName: 'นิติเวชตัดสิน',
      text: `ไม่ใช่! (ผิด) — ${pending.guesserName} หมดสิทธิ์ในการตัดสินคดีแล้ว เกมดำเนินต่อไป`,
      kind: 'solve',
    });
    this.broadcast(room);

    const t = setTimeout(() => {
      room.activeVerdict = null;

      // Check if any Investigator/Witness still holds a Police Badge
      const goodBadgesLeft = room.players.some(
        (p) =>
          (p.role === 'investigator' || p.role === 'witness') && p.hasBadge
      );
      if (!goodBadgesLeft) {
        this.finishGame(
          room,
          'murderer',
          'ผู้เล่นฝั่งสืบสวนหมดสิทธิ์ตัดสินคดีครบทุกคนแล้วยังไม่มีใครทายถูก — ฝ่ายฆาตกรและผู้สมรู้ร่วมคิดชนะทันที!'
        );
        return;
      }

      // Advance speaker queue if current speaker just solved, otherwise resume speaker timer
      const activeSpeakerToken = this.getCurrentSpeakerToken(room);
      if (pending.guesserToken === activeSpeakerToken) {
        room.pausedTimerRemainingMs = null;
        this.advanceToNextSpeaker(room);
        return;
      }

      const activeSpeaker = room.players.find(
        (p) => p.token === activeSpeakerToken
      );
      if (!activeSpeaker) {
        room.pausedTimerRemainingMs = null;
        this.advanceToNextSpeaker(room);
        return;
      }

      const resumeSec = Math.max(
        8,
        Math.ceil((room.pausedTimerRemainingMs ?? 20000) / 1000)
      );
      room.pausedTimerRemainingMs = null;
      room.turnStage = 'SPEAKING';
      this.setPhaseTimer(room, resumeSec, () => {
        if (room.phase !== 'INVESTIGATION' || room.turnStage !== 'SPEAKING') {
          return;
        }
        if (!activeSpeaker.isBotControlled) {
          this.openSpeakerDecisionPrompt(room);
        } else {
          this.advanceToNextSpeaker(room);
        }
      });
      this.broadcast(room);
      if (activeSpeaker.isBotControlled) {
        this.scheduleCurrentSpeakerBotTurn(room, activeSpeaker);
      }
    }, 3400);
    room.botTimers.push(t);
    return {};
  }

  // ============================================================================
  // WITNESS HUNT (30s SNIPER AIMING) -> 4.5s FULL-SCREEN REVEAL -> GAME OVER
  // ============================================================================
  private beginWitnessHunt(room: ServerRoom, murdererName: string) {
    this.clearRoomTimers(room);
    room.phase = 'WITNESS_HUNT';
    room.turnStage = null;
    room.witnessShot = null;

    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `ช้าก่อน! คดีนี้มี "พยาน" — ฆาตกร (${murdererName}) มีเวลา 30 วินาทีในการสังหารพยาน หากชี้ถูกทีมฆาตกรจะพลิกกลับมาชนะทันที แต่หากชี้ผิดหรือหมดเวลาจะถูกจับขึ้นศาล!`,
      kind: 'event',
    });

    this.setPhaseTimer(room, 30, () => this.autoCompleteWitnessHunt(room));
    this.emitSound(room.roomId, 'heartbeat');
    this.broadcast(room);

    const murderer = room.players.find((p) => p.token === room.murdererToken);
    if (murderer && murderer.isBotControlled) {
      this.scheduleAiWitnessHunt(room);
    }
  }

  private scheduleAiWitnessHunt(room: ServerRoom) {
    const t = setTimeout(async () => {
      if (room.phase !== 'WITNESS_HUNT') return;
      const murderer = room.players.find((p) => p.token === room.murdererToken);
      if (!murderer || !murderer.isBotControlled) return;

      const candidates = room.players.filter(
        (p) =>
          p.role !== 'forensic' &&
          p.role !== 'murderer' &&
          p.role !== 'accomplice'
      );
      if (candidates.length === 0) return;

      const pick = await pickAiWitnessTarget(
        candidates.map((c) => ({ token: c.token, nickname: c.nickname })),
        room.chat
      );
      if (room.phase !== 'WITNESS_HUNT') return;
      this.submitWitnessHunt(room.roomId, murderer.token, pick.targetToken);
    }, 4600);
    room.botTimers.push(t);
  }

  private autoCompleteWitnessHunt(room: ServerRoom) {
    if (room.phase !== 'WITNESS_HUNT') return;
    this.clearRoomTimers(room);
    const murderer = room.players.find((p) => p.token === room.murdererToken);
    const realWitness = room.players.find((p) => p.token === room.witnessToken);

    // 30s expired without shooting = automatic MISS -> Courtroom Prison Bars Animation!
    room.phase = 'WITNESS_SHOT_ANIM';
    room.timerEndsAt = null;
    room.witnessShot = {
      murdererName: murderer?.nickname ?? 'ฆาตกร',
      targetToken: '',
      targetName: 'หมดเวลา 30 วินาที (ไม่ได้ลั่นไก)',
      realWitnessName: realWitness?.nickname ?? '-',
      success: false,
      timedOut: true,
      firedAt: Date.now(),
    };

    this.emitSound(room.roomId, 'siren');
    this.broadcast(room);

    const animTimer = setTimeout(() => {
      if (room.phase !== 'WITNESS_SHOT_ANIM') return;
      this.finishGame(
        room,
        'investigators',
        `ฆาตกรสังหารพยานผิดคน! (หมดเวลา 30 วินาที) ฆาตกรถูกจับขึ้นศาล! (พยานตัวจริงคือ ${realWitness?.nickname ?? '-'})`,
        { witnessHuntTargetName: 'หมดเวลา (ชี้พลาด)', witnessHuntSuccess: false }
      );
    }, 4500);
    room.botTimers.push(animTimer);
  }

  public submitWitnessHunt(
    roomId: string,
    playerToken: string,
    targetToken: string
  ): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room || room.phase !== 'WITNESS_HUNT') {
      return { error: 'ไม่อยู่ในช่วงตามล่าพยาน' };
    }
    if (room.murdererToken !== playerToken) {
      return { error: 'เฉพาะฆาตกรเท่านั้นที่ชี้ตัวพยานได้' };
    }
    const target = room.players.find((p) => p.token === targetToken);
    if (
      !target ||
      target.role === 'forensic' ||
      target.role === 'murderer' ||
      target.role === 'accomplice'
    ) {
      return { error: 'เป้าหมายไม่ถูกต้อง' };
    }

    this.clearRoomTimers(room);
    const hitWitness = target.token === room.witnessToken;
    const murderer = room.players.find((p) => p.token === room.murdererToken);
    const realWitness = room.players.find((p) => p.token === room.witnessToken);

    // 4.5-Second Synchronized Full-Screen Sniper Shot / Courtroom Reveal Animation for EVERYONE!
    room.phase = 'WITNESS_SHOT_ANIM';
    room.timerEndsAt = null;
    room.witnessShot = {
      murdererName: murderer?.nickname ?? 'ฆาตกร',
      targetToken: target.token,
      targetName: target.nickname,
      realWitnessName: realWitness?.nickname ?? '-',
      success: hitWitness,
      timedOut: false,
      firedAt: Date.now(),
    };

    this.emitSound(room.roomId, hitWitness ? 'gunshot' : 'siren');
    this.broadcast(room);

    const animTimer = setTimeout(() => {
      if (room.phase !== 'WITNESS_SHOT_ANIM') return;
      if (hitWitness) {
        this.finishGame(
          room,
          'murderer',
          `ฆาตกรสังหารพยานได้ถูกต้อง! (${murderer?.nickname} กำจัดพยาน ${target.nickname}) — ทีมฆาตกรพลิกกลับมาชนะ!`,
          { witnessHuntTargetName: target.nickname, witnessHuntSuccess: true }
        );
      } else {
        this.finishGame(
          room,
          'investigators',
          `ฆาตกรสังหารพยานผิดคน! ยิงโดน ${target.nickname} (พยานตัวจริงคือ ${realWitness?.nickname}) — ฆาตกรถูกจับขึ้นศาล!`,
          { witnessHuntTargetName: target.nickname, witnessHuntSuccess: false }
        );
      }
    }, 4500);
    room.botTimers.push(animTimer);

    return {};
  }

  private finishGame(
    room: ServerRoom,
    winner: 'investigators' | 'murderer',
    reason: string,
    witnessExtra?: {
      witnessHuntTargetName: string;
      witnessHuntSuccess: boolean;
    }
  ) {
    this.clearRoomTimers(room);
    room.phase = 'GAME_OVER';
    room.timerEndsAt = null;
    room.pendingSolve = null;
    room.activeVerdict = null;
    room.witnessShot = null;
    room.analysisQueue = [];
    room.currentSpeakerIndex = 0;
    room.turnStage = null;

    const murderer = room.players.find((p) => p.token === room.murdererToken);
    const witness = room.players.find((p) => p.token === room.witnessToken);
    const accomplices = room.players.filter((p) =>
      room.accompliceTokens.includes(p.token)
    );

    const botsWithPersonality = room.players
      .filter((p) => p.isBot && p.personality && p.role)
      .map((p) => ({
        token: p.token,
        nickname: p.nickname,
        role: p.role!,
        personality: p.personality!,
      }));

    // Order post-game speakers so key roles (Forensic, Murderer, Accomplice, Witness) appear first
    const roleOrder: Record<RoleType, number> = {
      forensic: 0,
      murderer: 1,
      accomplice: 2,
      witness: 3,
      investigator: 4,
    };
    const orderedBots = [...botsWithPersonality].sort(
      (a, b) => roleOrder[a.role] - roleOrder[b.role]
    );

    const forensicPlayer = room.players.find(
      (p) => p.token === room.forensicToken
    );

    room.gameOver = {
      winner,
      reason,
      murdererToken: room.murdererToken ?? '',
      murdererName: murderer?.nickname ?? '-',
      accompliceNames: accomplices.map((a) => a.nickname),
      solutionMeans: room.solutionMeans ?? MEANS_DECK[0],
      solutionEvidence: room.solutionEvidence ?? EVIDENCE_DECK[0],
      witnessToken: witness?.token,
      witnessName: witness?.nickname,
      witnessHuntTargetName: witnessExtra?.witnessHuntTargetName,
      witnessHuntSuccess: witnessExtra?.witnessHuntSuccess,
      roleReveal: room.players.map((p) => ({
        token: p.token,
        nickname: p.nickname,
        role: p.role ?? 'investigator',
        isBot: p.isBot,
        personalityLabel: p.personality?.label,
      })),
      postGameReactions: [],
      postGameReactionsStatus: orderedBots.length > 0 ? 'loading' : 'ready',
    };

    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ปิดแฟ้มคดี',
      text: reason,
      kind: 'system',
    });

    this.emitSound(
      room.roomId,
      winner === 'investigators' ? 'victory' : 'defeat'
    );
    this.broadcast(room);

    // Fetch rich AI bot post-game debrief asynchronously for ALL AI bots in the room
    if (orderedBots.length > 0) {
      void generatePostGameReactions({
        winner,
        reason,
        forensicName: forensicPlayer?.nickname ?? 'นักนิติวิทยาศาสตร์',
        murdererName: room.gameOver.murdererName,
        accompliceNames: room.gameOver.accompliceNames,
        witnessName: room.gameOver.witnessName,
        witnessHuntTargetName: room.gameOver.witnessHuntTargetName,
        witnessHuntSuccess: room.gameOver.witnessHuntSuccess,
        solutionMeans: room.gameOver.solutionMeans.name,
        solutionEvidence: room.gameOver.solutionEvidence.name,
        solveAttempts: [...room.solveAttempts],
        recentChat: [...room.chat],
        roleReveal: room.gameOver.roleReveal.map((r) => ({
          nickname: r.nickname,
          role: r.role,
        })),
        bots: orderedBots,
      })
        .then((reactions) => {
          if (room.phase !== 'GAME_OVER' || !room.gameOver) return;
          if (reactions.length > 0) {
            room.gameOver.postGameReactions = reactions;
            room.gameOver.postGameReactionsStatus = 'ready';
            for (const rx of reactions) {
              this.pushMessage(room, {
                senderToken: rx.token,
                senderName: `${rx.nickname} (${ROLE_METADATA[rx.role].nameTh})`,
                text: rx.text,
                kind: 'chat',
                isBot: true,
              });
            }
            this.emitSound(room.roomId, 'chat');
          } else {
            room.gameOver.postGameReactionsStatus = 'error';
          }
          this.broadcast(room);
        })
        .catch(() => {
          if (room.phase === 'GAME_OVER' && room.gameOver) {
            room.gameOver.postGameReactionsStatus = 'error';
            this.broadcast(room);
          }
        });
    }
  }

  // ============================================================================
  // PLAY AGAIN (RETURNS EVERYONE TO THE EXACT SAME roomId LOBBY)
  // ============================================================================
  public playAgain(roomId: string, playerToken: string): { error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'ไม่พบห้อง' };
    if (room.phase !== 'GAME_OVER') return { error: 'เกมยังไม่จบ' };

    const actor = room.players.find((p) => p.token === playerToken);
    if (!actor) return { error: 'ไม่พบข้อมูลผู้เล่น' };

    this.clearRoomTimers(room);
    room.phase = 'LOBBY';
    room.round = 0;
    room.murdererToken = null;
    room.accompliceTokens = [];
    room.witnessToken = null;
    room.forensicToken = null;
    room.solutionMeans = null;
    room.solutionEvidence = null;
    room.activeTiles = [];
    room.activeEvent = null;
    room.pendingReplacementTile = null;
    room.pendingSolve = null;
    room.activeVerdict = null;
    room.witnessShot = null;
    room.pausedTimerRemainingMs = null;
    room.analysisQueue = [];
    room.currentSpeakerIndex = 0;
    room.roundSpeakingBotTokens = new Set();
    room.turnStage = null;
    room.spotlightNonce = 0;
    room.solveAttempts = [];
    room.gameOver = null;
    room.timerEndsAt = null;

    // Keep all human players (even briefly disconnected ones can rejoin same roomId!) and bots
    for (const p of room.players) {
      p.role = null;
      p.hasBadge = true;
      p.isReady = false;
      p.meansCards = [];
      p.evidenceCards = [];
      if (!p.isBot && p.connected) {
        p.isBotControlled = false;
      }
    }

    // Ensure at least one connected human is host
    if (!room.players.some((p) => p.isHost && p.connected && !p.isBot)) {
      const nextHost = room.players.find((p) => !p.isBot && p.connected);
      if (nextHost) {
        room.players.forEach((p) => {
          p.isHost = false;
        });
        nextHost.isHost = true;
      }
    }

    this.pushMessage(room, {
      senderToken: null,
      senderName: 'ระบบ',
      text: `${actor.nickname} เปิดรอบใหม่ในห้องเดิม (${room.roomId}) — เพื่อนที่หลุดไปสามารถกลับเข้าห้องนี้ได้ทันที`,
      kind: 'system',
    });

    this.broadcast(room);
    return {};
  }

  // ============================================================================
  // ROLE-FILTERED CLIENT STATE SERIALIZER (ZERO SECRET LEAKS)
  // ============================================================================
  public getClientState(room: ServerRoom, viewerToken: string): ClientGameState {
    const viewer = room.players.find((p) => p.token === viewerToken);
    const myRole = viewer?.role ?? null;
    const isOver = room.phase === 'GAME_OVER';

    const murderer = room.players.find((p) => p.token === room.murdererToken);
    const accomplices = room.players.filter((p) =>
      room.accompliceTokens.includes(p.token)
    );

    const secret: SecretKnowledge = { myRole };

    if (room.phase !== 'LOBBY') {
      if (
        myRole === 'forensic' ||
        myRole === 'murderer' ||
        myRole === 'accomplice' ||
        isOver
      ) {
        secret.murdererToken = room.murdererToken ?? undefined;
        secret.murdererName = murderer?.nickname;
        secret.accompliceTokens = [...room.accompliceTokens];
        secret.accompliceNames = accomplices.map((a) => a.nickname);
        if (room.solutionMeans && room.solutionEvidence) {
          secret.solution = {
            murdererToken: room.murdererToken ?? '',
            meansId: room.solutionMeans.id,
            evidenceId: room.solutionEvidence.id,
          };
        }
      } else if (myRole === 'witness') {
        // Witness sees Murderer + Accomplice(s) shuffled together, NOT who is which and NOT the cards
        const badGuys = room.players.filter(
          (p) =>
            p.token === room.murdererToken ||
            room.accompliceTokens.includes(p.token)
        );
        // Deterministic sort by token so it doesn't leak who is murderer
        badGuys.sort((a, b) => a.token.localeCompare(b.token));
        secret.witnessSuspectTokens = badGuys.map((p) => p.token);
        secret.witnessSuspectNames = badGuys.map((p) => p.nickname);
      }
    }

    const playersView: PublicPlayerView[] = room.players.map((p) => {
      let revealedRole: RoleType | undefined;
      if (p.role === 'forensic' || isOver || p.token === viewerToken) {
        revealedRole = p.role ?? undefined;
      } else if (
        (myRole === 'forensic' ||
          myRole === 'murderer' ||
          myRole === 'accomplice') &&
        (p.role === 'murderer' || p.role === 'accomplice')
      ) {
        revealedRole = p.role;
      }

      return {
        token: p.token,
        nickname: p.nickname,
        isHost: p.isHost,
        isBot: p.isBot,
        isBotControlled: p.isBotControlled,
        connected: p.connected,
        hasBadge: p.hasBadge,
        isReady: p.isReady,
        seatIndex: p.seatIndex,
        personalityLabel: p.isBot ? p.personality?.label : undefined,
        personalityAge: p.isBot ? p.personality?.age : undefined,
        personalityGender: p.isBot ? p.personality?.gender : undefined,
        meansCards: p.meansCards,
        evidenceCards: p.evidenceCards,
        revealedRole,
        isForensic: p.role === 'forensic',
      };
    });

    const activeHumans = room.players.filter(
      (p) =>
        !p.isBot &&
        p.connected &&
        !p.isBotControlled &&
        (p.role === 'forensic' || p.hasBadge)
    );
    const readyCount = activeHumans.filter((p) => p.isReady).length;
    const reviewers = room.players.filter(
      (p) => p.role !== 'forensic' && p.hasBadge
    );
    const reviewReadyCount = reviewers.filter((p) => p.isReady).length;

    const currentSpeakerToken = this.getCurrentSpeakerToken(room);
    const currentSpeaker = currentSpeakerToken
      ? room.players.find((p) => p.token === currentSpeakerToken)
      : undefined;

    return {
      roomId: room.roomId,
      phase: room.phase,
      round: room.round,
      maxRounds: room.maxRounds,
      settings: room.settings,
      selfToken: viewerToken,
      players: playersView,
      secret,
      activeTiles: room.activeTiles,
      activeEvent: room.activeEvent,
      pendingReplacementTile:
        myRole === 'forensic' && room.phase === 'FORENSIC_REPLACE'
          ? room.pendingReplacementTile
          : null,
      pendingSolve: room.pendingSolve
        ? {
            id: room.pendingSolve.id,
            round: room.pendingSolve.round,
            guesserToken: room.pendingSolve.guesserToken,
            guesserName: room.pendingSolve.guesserName,
            suspectToken: room.pendingSolve.suspectToken,
            suspectName: room.pendingSolve.suspectName,
            meansCard: room.pendingSolve.meansCard,
            evidenceCard: room.pendingSolve.evidenceCard,
            // Only Forensic Scientist receives isActuallyCorrect! Never leak to others
            isActuallyCorrect:
              myRole === 'forensic'
                ? room.pendingSolve.isActuallyCorrect
                : undefined,
          }
        : null,
      activeVerdict: room.activeVerdict,
      witnessShot: room.witnessShot,
      timerEndsAt: room.timerEndsAt,
      timerDurationSec: room.timerDurationSec,
      currentSpeakerToken,
      currentSpeakerName: currentSpeaker?.nickname ?? null,
      speakerPosition:
        room.phase === 'INVESTIGATION' && room.analysisQueue.length > 0
          ? Math.min(room.currentSpeakerIndex + 1, room.analysisQueue.length)
          : 0,
      speakerTotal:
        room.phase === 'INVESTIGATION' ? room.analysisQueue.length : 0,
      turnStage: room.phase === 'INVESTIGATION' ? room.turnStage : null,
      spotlightNonce: room.spotlightNonce,
      reviewReadyCount,
      reviewTotalCount: reviewers.length,
      readyCount,
      humanActiveCount: activeHumans.length,
      solveAttempts: room.solveAttempts,
      chat: room.chat,
      nightSecretChat:
        myRole === 'murderer' || myRole === 'accomplice'
          ? room.nightSecretChat
          : [],
      typingBotName: room.typingBotName,
      gameOver: room.gameOver,
      aiStatus: getAiProviderStatus(),
    };
  }
}

export type { ServerRoom };
