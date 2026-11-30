import React, { useState, useEffect, useRef } from 'react';
import {
  Clock,
  CheckCircle2,
  Send,
  Eye,
  EyeOff,
  BookOpen,
  Volume2,
  VolumeX,
  LogOut,
  Zap,
  RefreshCw,
  AlertCircle,
  MessageSquare,
  Layers,
  Users,
  Mic,
  SkipForward,
  Search,
  Crosshair,
  Play,
  ShieldAlert,
} from 'lucide-react';
import type {
  ClientGameState,
  EvidenceCard,
  MeansCard,
} from '../shared/types.ts';
import { ROLE_METADATA } from '../shared/gameData.ts';
import {
  EvidenceIconSvg,
  MeansIconSvg,
  PoliceBadgeSvg,
  RoleArtBadge,
  TABLE_MAT_SRC,
  WoodenBulletSvg,
} from './SvgAssets.tsx';
import {
  CardZoomModal,
  ForensicJudgeModal,
  GameOverModal,
  NightPhaseOverlay,
  SecretRoleModal,
  SolveModal,
  SpeakerDecisionModal,
  VerdictAnnouncementOverlay,
  WitnessHuntModal,
  WitnessShotAnimationOverlay,
} from './GameModals.tsx';
import { soundFx } from '../utils/sound.ts';

interface GameBoardProps {
  state: ClientGameState;
  muted: boolean;
  errorMsg: string | null;
  onToggleMute: () => void;
  onOpenRules: () => void;
  onLeaveRoom: () => void;
  onMurdererSelect: (meansId: string, evidenceId: string) => void;
  onSendNightSecretChat: (text: string) => void;
  onForensicDraftBullet: (tileId: string, optionIndex: number) => void;
  onForensicConfirmSetup: () => void;
  onForensicReplaceTile: (
    replaceTileId: string | null,
    newBulletIndex: number,
    extraAction?: { tileId: string; optionIndex: number }
  ) => void;
  onSendChat: (text: string) => void;
  onToggleReady: () => void;
  onToggleReviewReady: () => void;
  onForensicStartAnalysis: () => void;
  onFinishTurn: () => void;
  onSpeakerDecision: (action: 'skip' | 'solve') => void;
  onCancelSolvePicking: () => void;
  onSubmitSolve: (
    suspectToken: string,
    meansId: string,
    evidenceId: string
  ) => void;
  onForensicVerdict: (verdict: 'yes' | 'no') => void;
  onPickWitness: (targetToken: string) => void;
  onPlayAgain: () => void;
}

type CardMark = 'none' | 'suspect' | 'ruled_out';

const QUICK_ANALYSIS_CHIPS = [
  'ไทล์นิติเวชชี้ชัดเลยนะ',
  'อาวุธนี้เข้าแก๊ปสุดๆ',
  'หลักฐานนี้น่าสงสัยมาก',
  'ไม่ใช่ผม/หนูแน่นอน',
  'ขอดูเบาะแสรอบหน้าก่อน',
  'คนนี้มีพิรุธหนักมาก!',
];

export function GameBoard({
  state,
  muted,
  errorMsg,
  onToggleMute,
  onOpenRules,
  onLeaveRoom,
  onMurdererSelect,
  onSendNightSecretChat,
  onForensicDraftBullet,
  onForensicConfirmSetup,
  onForensicReplaceTile,
  onSendChat,
  onToggleReady,
  onToggleReviewReady,
  onForensicStartAnalysis,
  onFinishTurn,
  onSpeakerDecision,
  onCancelSolvePicking,
  onSubmitSolve,
  onForensicVerdict,
  onPickWitness,
  onPlayAgain,
}: GameBoardProps) {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [roleVisible, setRoleVisible] = useState(true);
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [mobileTab, setMobileTab] = useState<'board' | 'players' | 'chat'>(
    'players'
  );
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [unreadBoardUpdate, setUnreadBoardUpdate] = useState(false);

  // Personal local deduction marks on cards (click to cycle: none -> suspect -> ruled_out)
  const [cardMarks, setCardMarks] = useState<Record<string, CardMark>>({});
  const [zoomedCard, setZoomedCard] = useState<{
    ownerName: string;
    kind: 'means' | 'evidence';
    card: MeansCard | EvidenceCard;
    isSolution: boolean;
  } | null>(null);

  // Solve modal state
  const [solveOpen, setSolveOpen] = useState(false);
  const [solvePreSuspect, setSolvePreSuspect] = useState('');
  const [solvePreMeans, setSolvePreMeans] = useState('');
  const [solvePreEvidence, setSolvePreEvidence] = useState('');

  // Forensic replace draft state
  const [replaceTargetTileId, setReplaceTargetTileId] = useState<string>('');
  const [newTileBulletIdx, setNewTileBulletIdx] = useState<number | null>(null);
  const [extraBulletAction, setExtraBulletAction] = useState<{
    tileId: string;
    optionIndex: number;
  } | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastTickSecRef = useRef<number>(-1);
  const prevChatLenRef = useRef<number>(state.chat.length);
  const prevTilesSigRef = useRef<string>('');
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const self = state.players.find((p) => p.token === state.selfToken);
  const myRole = state.secret.myRole;
  const isForensic = myRole === 'forensic';
  const roleMeta = myRole ? ROLE_METADATA[myRole] : null;
  const suspects = state.players.filter((p) => !p.isForensic);
  const forensicPlayer = state.players.find((p) => p.isForensic);

  const isMySpeakerTurn =
    state.phase === 'INVESTIGATION' &&
    state.currentSpeakerToken === state.selfToken;
  const isMySolvePicking =
    isMySpeakerTurn && state.turnStage === 'SOLVE_PICKING';

  // Reset forensic replace draft whenever phase changes
  useEffect(() => {
    setReplaceTargetTileId('');
    setNewTileBulletIdx(null);
    setExtraBulletAction(null);
  }, [state.phase, state.round]);

  // Auto-open 30s SolveModal when server enters SOLVE_PICKING for this player
  useEffect(() => {
    if (isMySolvePicking) {
      setSolvePreSuspect((curr) => curr || suspects[0]?.token || '');
      setSolveOpen(true);
    } else if (state.turnStage !== 'SOLVE_PICKING' && state.pendingSolve) {
      setSolveOpen(false);
    }
  }, [isMySolvePicking, state.turnStage, state.pendingSolve]);

  // Accurate countdown timer synced to server epoch ms
  useEffect(() => {
    if (!state.timerEndsAt) {
      setSecondsLeft(0);
      return;
    }
    const update = () => {
      const rem = Math.max(
        0,
        Math.ceil((state.timerEndsAt! - Date.now()) / 1000)
      );
      setSecondsLeft(rem);
      if (
        state.phase === 'INVESTIGATION' &&
        rem > 0 &&
        rem <= 10 &&
        rem !== lastTickSecRef.current
      ) {
        lastTickSecRef.current = rem;
        soundFx.play('tick');
      }
    };
    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [state.timerEndsAt, state.phase]);

  // Auto-scroll chat & track unread badges for mobile bottom navigation
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    const diff = state.chat.length - prevChatLenRef.current;
    if (diff > 0 && mobileTab !== 'chat') {
      setUnreadChatCount((c) => Math.min(99, c + diff));
    }
    prevChatLenRef.current = state.chat.length;
  }, [state.chat.length, state.typingBotName, mobileTab]);

  // Track Forensic board updates (bullet placements / tile replacements) for mobile badge
  useEffect(() => {
    const sig = state.activeTiles
      .map((t) => `${t.id}:${t.bulletIndex}:${t.extraBulletIndex ?? ''}`)
      .join('|');
    if (prevTilesSigRef.current && prevTilesSigRef.current !== sig && mobileTab !== 'board') {
      setUnreadBoardUpdate(true);
    }
    prevTilesSigRef.current = sig;
  }, [state.activeTiles, mobileTab]);

  // Auto-switch mobile Forensic to board tab during setup/replace
  useEffect(() => {
    if (
      isForensic &&
      (state.phase === 'FORENSIC_SETUP' || state.phase === 'FORENSIC_REPLACE')
    ) {
      setMobileTab('board');
    }
  }, [isForensic, state.phase]);

  const switchMobileTab = (tab: 'board' | 'players' | 'chat') => {
    setMobileTab(tab);
    if (tab === 'chat') {
      setUnreadChatCount(0);
      setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
    if (tab === 'board') {
      setUnreadBoardUpdate(false);
    }
  };

  const setExactCardMark = (cardId: string, next: CardMark) => {
    soundFx.play('click');
    setCardMarks((prev) => ({ ...prev, [cardId]: next }));
  };

  const cycleCardMark = (cardId: string) => {
    soundFx.play('click');
    setCardMarks((prev) => {
      const curr = prev[cardId] ?? 'none';
      const next: CardMark =
        curr === 'none'
          ? 'suspect'
          : curr === 'suspect'
            ? 'ruled_out'
            : 'none';
      return { ...prev, [cardId]: next };
    });
  };

  const startLongPressZoom = (item: {
    ownerName: string;
    kind: 'means' | 'evidence';
    card: MeansCard | EvidenceCard;
    isSolution: boolean;
  }) => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      soundFx.play('click');
      setZoomedCard(item);
    }, 450);
  };

  const cancelLongPressZoom = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const openSolveForSuspect = (
    suspectToken: string,
    meansId = '',
    evidenceId = ''
  ) => {
    setSolvePreSuspect(suspectToken);
    setSolvePreMeans(meansId);
    setSolvePreEvidence(evidenceId);
    setSolveOpen(true);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatInput);
    setChatInput('');
  };

  const phaseTitleMap: Record<string, string> = {
    NIGHT: 'ขั้นตอน 1/2 · ฆาตกรเลือกไพ่',
    FORENSIC_SETUP: 'ขั้นตอน 2/2 · นิติวางเบาะแส (1 นาที)',
    PRE_ANALYSIS_REVIEW: 'ปรึกษา & ตรวจหลักฐาน',
    INVESTIGATION: 'อภิปรายและสืบสวน',
    FORENSIC_REPLACE: 'นิติวางเบาะแสเพิ่ม (1 นาที)',
    WITNESS_HUNT: 'ฆาตกรเล็งเป้าหมายพยาน',
    WITNESS_SHOT_ANIM: 'ลั่นไกตัดสินชะตา',
    GAME_OVER: 'ปิดแฟ้มคดี',
  };

  const timerPct =
    state.timerDurationSec > 0
      ? Math.max(0, Math.min(100, (secondsLeft / state.timerDurationSec) * 100))
      : 0;

  const canConfirmForensicSetup =
    isForensic &&
    state.phase === 'FORENSIC_SETUP' &&
    state.activeTiles.every((t) => t.bulletIndex !== null);

  const isExtraTileEvent =
    state.activeEvent?.effectCode === 'EXTRA_SCENE_TILE';
  const canConfirmForensicReplace =
    isForensic &&
    state.phase === 'FORENSIC_REPLACE' &&
    newTileBulletIdx !== null &&
    (isExtraTileEvent || Boolean(replaceTargetTileId));

  const showSolutionHighlight = (
    playerToken: string,
    cardId: string,
    kind: 'means' | 'evidence'
  ) => {
    if (!roleVisible || !state.secret.solution) return false;
    if (state.secret.solution.murdererToken !== playerToken) return false;
    return kind === 'means'
      ? state.secret.solution.meansId === cardId
      : state.secret.solution.evidenceId === cardId;
  };

  const canUseSolveNow =
    state.phase === 'INVESTIGATION' &&
    Boolean(self && !isForensic && self.hasBadge);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#0B0E14] text-slate-100 flex flex-col">
      {/* Subtle Forensic Tabletop Texture */}
      <img
        src={TABLE_MAT_SRC}
        alt=""
        referrerPolicy="no-referrer"
        className="fixed inset-0 w-full h-full object-cover opacity-22 pointer-events-none select-none"
      />

      {/* =================================================================== */}
      {/* STICKY TOP COMPACT HUD BAR                                          */}
      {/* =================================================================== */}
      <header className="relative z-20 shrink-0 bg-[#0D111A]/96 border-b border-white/10 px-3 sm:px-4 py-2 sm:py-2.5">
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          {/* Zone 1: Case ID + Phase + Round */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="font-display text-sm sm:text-base font-bold tracking-wider text-white whitespace-nowrap hidden sm:inline">
              CS FILES
            </span>
            <span className="font-mono-num text-xs text-amber-300 font-semibold whitespace-nowrap">
              {state.roomId}
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-xs text-slate-200 font-medium truncate">
              รอบ{' '}
              <span className="font-mono-num text-sky-300 font-bold">
                {state.round}/{state.maxRounds}
              </span>
              <span className="hidden md:inline">
                {' '}
                — {phaseTitleMap[state.phase] ?? state.phase}
              </span>
            </span>
          </div>

          {/* Zone 2: Prominent Countdown + Ready/Pass */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {state.timerEndsAt && (
              <div className="flex items-center gap-2 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-[#141B29] border border-white/10">
                <Clock
                  className={`w-4 h-4 shrink-0 ${
                    secondsLeft <= 10 ? 'text-rose-400' : 'text-amber-400'
                  }`}
                />
                <div className="sm:w-28 space-y-0.5 sm:space-y-1">
                  <div className="flex items-center justify-between gap-1.5 text-xs sm:text-[11px] leading-none">
                    <span className="text-slate-400 hidden sm:inline">เวลา</span>
                    <span
                      className={`font-mono-num font-bold text-sm sm:text-xs ${
                        secondsLeft <= 10 ? 'text-rose-400' : 'text-white'
                      }`}
                    >
                      {secondsLeft}s
                    </span>
                  </div>
                  <div className="hidden sm:block h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        secondsLeft <= 10 ? 'bg-rose-500' : 'bg-amber-400'
                      }`}
                      style={{ width: `${timerPct}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {state.phase === 'INVESTIGATION' &&
              self &&
              !self.isBot &&
              (isForensic || self.hasBadge) && (
                <button
                  type="button"
                  onClick={onToggleReady}
                  className={`hidden lg:flex px-3 py-1.5 rounded-lg text-xs font-semibold items-center gap-1.5 border transition-colors whitespace-nowrap ${
                    self.isReady
                      ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200'
                      : 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {self.isReady ? 'ยืนยันแล้ว' : 'ข้ามรอบ'}
                  <span className="font-mono-num text-[11px] opacity-80">
                    ({state.readyCount}/{state.humanActiveCount})
                  </span>
                </button>
              )}
          </div>

          {/* Zone 3: Secret Role Pop-up Button + Solve CTA (Desktop) + Utility */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {canUseSolveNow && (
              <button
                type="button"
                onClick={() => openSolveForSuspect(suspects[0]?.token ?? '')}
                className="hidden lg:flex px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <PoliceBadgeSvg active={true} size={18} />
                ใช้ตราตำรวจไขคดี
              </button>
            )}

            {/* Mobile Privacy Pop-up Trigger ("บทบาทลับของฉัน") */}
            <button
              type="button"
              onClick={() => setRoleModalOpen(true)}
              className="lg:hidden px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 flex items-center gap-1.5 whitespace-nowrap"
              title="เปิดดูบทบาทลับของฉัน"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              บทบาทลับ
            </button>

            {/* Desktop Inline Role Visibility Toggle */}
            <button
              type="button"
              onClick={() => setRoleVisible((v) => !v)}
              className="hidden lg:flex px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 items-center gap-1.5 whitespace-nowrap"
              title="ซ่อน/แสดงบทบาทลับ"
            >
              {roleVisible ? (
                <EyeOff className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>{roleVisible ? 'ซ่อนบทบาท' : 'ดูบทบาท'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenRules}
              className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
              aria-label="กติกา"
            >
              <BookOpen className="w-4 h-4 text-amber-400" />
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
              aria-label="เปิด/ปิดเสียง"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-sky-300" />
              )}
            </button>

            <button
              type="button"
              onClick={onLeaveRoom}
              className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center bg-rose-950/40 hover:bg-rose-950/70 border border-rose-500/30 text-rose-300"
              title="ออกจากห้อง"
              aria-label="ออกจากห้อง"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-2 px-3 py-1.5 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {errorMsg}
          </div>
        )}
      </header>

      {/* =================================================================== */}
      {/* PINNED PRE-ANALYSIS REVIEW BANNER (ALL ROUNDS 1, 2, 3 — 60s)        */}
      {/* =================================================================== */}
      {state.phase === 'PRE_ANALYSIS_REVIEW' && (
        <section className="relative z-20 shrink-0 bg-sky-950/80 border-b border-sky-400/40 px-3 sm:px-5 py-2.5 sm:py-3 animate-spotlight-reveal">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-sky-200 font-semibold">
                <span>
                  ช่วงปรึกษาและตรวจสอบหลักฐาน รอบที่ {state.round}/
                  {state.maxRounds}
                </span>
                <span aria-hidden="true" className="text-sky-400/60">
                  ·
                </span>
                <span className="font-mono-num text-amber-300 font-bold">
                  พร้อมแล้ว {state.reviewReadyCount}/{state.reviewTotalCount} คน
                </span>
              </div>
              <p className="text-xs text-slate-200/90 mt-0.5 leading-snug">
                {state.round === 1
                  ? 'เลื่อนดูแผ่นป้ายเบาะแสชุดแรกเทียบกับการ์ดทุกคน และพิมพ์แชทปรึกษากันได้ เมื่อพร้อมครบ 100% จะเริ่มคิววิเคราะห์ทีละคนทันที'
                  : `นิติเวชวางเบาะแสเพิ่มเติมรอบ ${state.round} แล้ว! เลื่อนดูการ์ดทุกคนเทียบกับเบาะแสใหม่และพิมพ์แชทปรึกษากัน ก่อนเริ่มคิววิเคราะห์ทีละคน`}
              </p>
            </div>

            {isForensic ? (
              <button
                type="button"
                onClick={onForensicStartAnalysis}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-all whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                เข้าสู่ขั้นตอนวิเคราะห์เลย (Start Analysis)
              </button>
            ) : self && !self.isBot && self.hasBadge ? (
              <button
                type="button"
                onClick={onToggleReviewReady}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl font-display font-bold text-sm flex items-center justify-center gap-2 border transition-all whitespace-nowrap shrink-0 ${
                  self.isReady
                    ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white'
                    : 'bg-amber-500 hover:bg-amber-400 border-amber-300 text-slate-950'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                {self.isReady
                  ? `พร้อมวิเคราะห์แล้ว (${state.reviewReadyCount}/${state.reviewTotalCount})`
                  : 'ปรึกษา/ตรวจหลักฐานครบแล้ว (พร้อมวิเคราะห์)'}
              </button>
            ) : (
              self &&
              !self.isBot && (
                <div className="px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-white/10 text-xs font-medium text-slate-400 whitespace-nowrap shrink-0">
                  ใช้สิทธิ์ชี้ตัวไปแล้ว · ข้ามคิววิเคราะห์อัตโนมัติ
                </div>
              )
            )}
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* 3-COLUMN TABLETOP WORKSPACE                                         */}
      {/* =================================================================== */}
      <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
        {/* ----------------------------------------------------------------- */}
        {/* LEFT COLUMN: FORENSIC SCENE TILES & WOODEN BULLETS                */}
        {/* ----------------------------------------------------------------- */}
        <aside
          className={`${
            mobileTab === 'board' ? 'flex' : 'hidden'
          } lg:flex flex-col w-full lg:w-[330px] xl:w-[360px] shrink-0 border-r border-white/10 bg-[#0F141F]/92 overflow-hidden`}
        >
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                กระดานนิติวิทยาศาสตร์
              </h2>
              <p className="text-[11px] text-slate-400">
                นักนิติฯ: {forensicPlayer?.nickname ?? '-'}
                {forensicPlayer?.isBotControlled ? ' · AI' : ''}
              </p>
            </div>
            <div className="flex items-center gap-1 text-xs text-amber-300 font-mono-num">
              <WoodenBulletSvg size={16} />
              <span>
                {state.activeTiles.filter((t) => t.bulletIndex !== null).length}
                /{state.activeTiles.length}
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {/* Active Event Tile Callout */}
            {state.activeEvent && (
              <div className="p-3 rounded-lg bg-amber-950/35 border border-amber-500/40 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                  <Zap className="w-3.5 h-3.5" />
                  อีเว้นรอบ {state.round}: {state.activeEvent.title}
                </div>
                <p className="text-xs text-amber-100/90 leading-relaxed">
                  {state.activeEvent.effectDescription}
                </p>
              </div>
            )}

            {/* Forensic Setup Banner (Human Forensic) */}
            {isForensic && state.phase === 'FORENSIC_SETUP' && (
              <div className="p-3.5 rounded-lg bg-sky-950/50 border border-sky-400/45 space-y-2.5">
                <div className="text-xs font-bold text-sky-200">
                  หน้าที่ของคุณ: วางกระสุนไม้ 6 นัดเพื่อใบ้คำตอบ
                </div>
                <p className="text-[11px] text-slate-300">
                  คลิกตัวเลือก 1 ข้อบนแต่ละไทล์ทั้ง 6 ใบ เพื่อชี้นำทีมสืบสวนไปยังอาวุธและหลักฐานของฆาตกร
                </p>
                <button
                  type="button"
                  disabled={!canConfirmForensicSetup}
                  onClick={onForensicConfirmSetup}
                  className="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition-colors disabled:opacity-40"
                >
                  ยืนยันกระสุนไม้ทั้ง 6 นัด (เข้าช่วงปรึกษารอบ 1)
                </button>
              </div>
            )}

            {/* Forensic Replace Tile Drawer (Round 2 & 3, Human Forensic) */}
            {isForensic &&
              state.phase === 'FORENSIC_REPLACE' &&
              state.pendingReplacementTile && (
                <div className="p-3.5 rounded-lg bg-sky-950/55 border border-sky-400/50 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-sky-200">
                    <RefreshCw className="w-3.5 h-3.5" />
                    ไทล์ใบใหม่รอบ {state.round}:{' '}
                    {state.pendingReplacementTile.title}
                  </div>
                  <p className="text-[11px] text-slate-300">
                    {isExtraTileEvent
                      ? 'อีเว้นพิเศษ! ไทล์นี้จะถูกเพิ่มเป็นใบที่ 7 โดยไม่ต้องถอดไทล์เก่า — เลือกตัวเลือกที่จะปักกระสุนไม้ด้านล่าง'
                      : '1) เลือกไทล์จุดเกิดเหตุเก่าด้านล่างที่จะเปลี่ยนออก 2) เลือกตัวเลือกบนไทล์ใหม่นี้'}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {state.pendingReplacementTile.options.map((opt, idx) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          soundFx.play('bullet');
                          setNewTileBulletIdx(idx);
                        }}
                        className={`px-2 py-1.5 rounded text-xs text-left flex items-center justify-between gap-1 border transition-colors ${
                          newTileBulletIdx === idx
                            ? 'bg-amber-500/25 border-amber-400 text-amber-100 font-semibold'
                            : 'bg-[#0B111E] border-white/10 text-slate-300 hover:border-sky-400/60'
                        }`}
                      >
                        <span className="truncate">{opt}</span>
                        {newTileBulletIdx === idx && (
                          <WoodenBulletSvg size={14} />
                        )}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={!canConfirmForensicReplace}
                    onClick={() =>
                      onForensicReplaceTile(
                        isExtraTileEvent ? null : replaceTargetTileId,
                        newTileBulletIdx ?? 0,
                        extraBulletAction ?? undefined
                      )
                    }
                    className="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition-colors disabled:opacity-40"
                  >
                    ยืนยันเบาะแสใหม่รอบ {state.round} (เข้าช่วงปรึกษา)
                  </button>
                </div>
              )}

            {/* Active Scene Tiles */}
            {state.activeTiles.map((tile) => {
              const isCause = tile.kind === 'cause';
              const isLocation = tile.kind === 'location';
              const canPickReplaceTarget =
                isForensic &&
                state.phase === 'FORENSIC_REPLACE' &&
                !isExtraTileEvent &&
                tile.kind === 'scene';
              const isSelectedForReplace = replaceTargetTileId === tile.id;

              const canExtraBullet =
                isForensic &&
                state.phase === 'FORENSIC_REPLACE' &&
                (state.activeEvent?.effectCode === 'EXTRA_BULLET' ||
                  state.activeEvent?.effectCode === 'MOVE_BULLET');

              return (
                <div
                  key={tile.id}
                  className={`rounded-lg border overflow-hidden transition-colors ${
                    isSelectedForReplace
                      ? 'border-rose-400 bg-rose-950/25'
                      : isCause
                        ? 'border-rose-500/35 bg-[#191219]'
                        : isLocation
                          ? 'border-sky-500/35 bg-[#111927]'
                          : 'border-white/12 bg-[#141A26]'
                  }`}
                >
                  <div
                    className={`px-3 py-2 flex items-center justify-between gap-2 border-b ${
                      isCause
                        ? 'bg-rose-950/50 border-rose-500/25'
                        : isLocation
                          ? 'bg-sky-950/50 border-sky-500/25'
                          : 'bg-white/[0.03] border-white/8'
                    }`}
                  >
                    <span className="text-xs font-bold text-white">
                      {tile.title}
                      {tile.replacedInRound ? (
                        <span className="ml-1.5 text-[10px] font-normal text-amber-300">
                          · ใหม่รอบ {tile.replacedInRound}
                        </span>
                      ) : null}
                    </span>

                    {canPickReplaceTarget && (
                      <button
                        type="button"
                        onClick={() => setReplaceTargetTileId(tile.id)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                          isSelectedForReplace
                            ? 'bg-rose-500 text-white'
                            : 'bg-white/10 text-slate-300 hover:bg-rose-500/40'
                        }`}
                      >
                        {isSelectedForReplace ? 'จะเปลี่ยนใบนี้' : 'เปลี่ยนออก'}
                      </button>
                    )}
                  </div>

                  {tile.isHiddenTemporarily ? (
                    <div className="p-4 text-center text-xs text-amber-300/80 bg-black/50">
                      ไฟฟ้าดับชั่วคราว — กำลังกู้คืนข้อมูลไทล์นี้...
                    </div>
                  ) : (
                    <div className="p-2 grid grid-cols-2 gap-1.5">
                      {tile.options.map((opt, idx) => {
                        const hasBullet = tile.bulletIndex === idx;
                        const hasExtra =
                          tile.extraBulletIndex === idx ||
                          (extraBulletAction?.tileId === tile.id &&
                            extraBulletAction?.optionIndex === idx);
                        const clickableSetup =
                          isForensic && state.phase === 'FORENSIC_SETUP';

                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={!clickableSetup && !canExtraBullet}
                            onClick={() => {
                              if (clickableSetup) {
                                onForensicDraftBullet(tile.id, idx);
                              } else if (canExtraBullet) {
                                soundFx.play('bullet');
                                setExtraBulletAction({
                                  tileId: tile.id,
                                  optionIndex: idx,
                                });
                              }
                            }}
                            className={`px-2 py-1.5 rounded text-xs text-left flex items-center justify-between gap-1 border transition-colors ${
                              hasBullet
                                ? 'bg-amber-500/20 border-amber-400/70 text-amber-100 font-semibold'
                                : hasExtra
                                  ? 'bg-rose-500/20 border-rose-400/70 text-rose-100 font-semibold'
                                  : clickableSetup || canExtraBullet
                                    ? 'bg-[#0C111B] border-white/10 text-slate-300 hover:border-sky-400/60 cursor-pointer'
                                    : 'bg-[#0C111B]/70 border-white/5 text-slate-400 cursor-default'
                            }`}
                          >
                            <span className="truncate">{opt}</span>
                            {hasBullet && <WoodenBulletSvg size={15} />}
                            {!hasBullet && hasExtra && (
                              <WoodenBulletSvg size={15} extra={true} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* ----------------------------------------------------------------- */}
        {/* CENTER COLUMN: SECRET ROLE STRIP + SUSPECTS & CARDS TABLE         */}
        {/* ----------------------------------------------------------------- */}
        <main
          className={`${
            mobileTab === 'players' ? 'flex' : 'hidden'
          } lg:flex flex-1 flex-col min-w-0 overflow-hidden`}
        >
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Compact Secret Role Briefing Strip (Desktop inline; Mobile uses Top Bar Pop-up for privacy) */}
            {myRole && roleMeta && (
              <section className="hidden lg:flex rounded-xl bg-[#121826]/95 border border-white/12 px-4 py-3 flex-wrap items-center justify-between gap-3">
                {roleVisible ? (
                  <>
                    <div className="flex items-center gap-3 min-w-0">
                      <RoleArtBadge role={myRole} size="sm" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-bold text-white">
                            {roleMeta.nameTh}
                          </span>
                          <span className="text-slate-500" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              roleMeta.team === 'murderer'
                                ? 'text-rose-400'
                                : myRole === 'witness'
                                  ? 'text-amber-300'
                                  : 'text-sky-300'
                            }`}
                          >
                            {roleMeta.team === 'murderer'
                              ? 'ฝ่ายฆาตกร'
                              : 'ฝ่ายสืบสวน'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-300 mt-0.5">
                          {(myRole === 'forensic' ||
                            myRole === 'murderer' ||
                            myRole === 'accomplice') &&
                          state.secret.murdererName ? (
                            <span>
                              ฆาตกร:{' '}
                              <strong className="text-rose-300">
                                {state.secret.murdererName}
                              </strong>
                              {state.secret.accompliceNames &&
                              state.secret.accompliceNames.length > 0
                                ? ` · ผู้สมรู้ร่วมคิด: ${state.secret.accompliceNames.join(', ')}`
                                : ''}
                              {state.secret.solution
                                ? ' · ไพ่คำตอบถูกตีกรอบสีทองไว้บนโต๊ะแล้ว'
                                : ''}
                            </span>
                          ) : myRole === 'witness' ? (
                            <span className="text-amber-200">
                              กลุ่มผู้ต้องสงสัยที่คุณเห็น:{' '}
                              <strong>
                                {(state.secret.witnessSuspectNames ?? []).join(
                                  ' / '
                                )}
                              </strong>{' '}
                              (ห้ามเปิดเผยตัวว่าคุณคือพยาน!)
                            </span>
                          ) : (
                            <span>
                              คลิกไพ่ใดก็ได้เพื่อทำเครื่องหมายโน้ตส่วนตัว (น่าสงสัย / ตัดออก)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {self && !isForensic && (
                      <div className="flex items-center gap-2 text-xs shrink-0">
                        <PoliceBadgeSvg active={self.hasBadge} size={22} />
                        <span
                          className={
                            self.hasBadge
                              ? 'text-amber-300 font-semibold'
                              : 'text-slate-500'
                          }
                        >
                          {self.hasBadge ? 'ตราตำรวจพร้อมใช้' : 'ใช้ตราไปแล้ว'}
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-xs text-slate-400">
                    ซ่อนข้อมูลบทบาทลับอยู่ — กดปุ่ม "ดูบทบาท" ด้านบนเพื่อเปิดดู
                  </div>
                )}
              </section>
            )}

            {/* Turn-by-Turn Speaker Spotlight Card during INVESTIGATION */}
            {state.phase === 'INVESTIGATION' && state.currentSpeakerName && (
              <section
                key={`spotlight-${state.spotlightNonce}-${state.turnStage}`}
                className={`rounded-xl border px-4 py-3.5 animate-spotlight-reveal flex flex-wrap items-center justify-between gap-3 ${
                  state.turnStage === 'SOLVE_PICKING'
                    ? 'bg-amber-950/45 border-amber-400/65'
                    : isMySpeakerTurn
                      ? 'bg-sky-950/45 border-sky-400/60'
                      : 'bg-[#141A29]/95 border-amber-500/35'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                      state.turnStage === 'SOLVE_PICKING'
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                        : isMySpeakerTurn
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-300'
                          : 'bg-amber-500/12 border-amber-500/35 text-amber-300'
                    }`}
                  >
                    <Mic className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                      <span className="font-mono-num font-semibold text-amber-300">
                        คิวที่ {state.speakerPosition}/{state.speakerTotal}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span>
                        {state.turnStage === 'SOLVE_PICKING'
                          ? 'กำลังเลือกหลักฐานชี้ตัวคนร้าย (จับเวลา 30 วินาที)'
                          : state.turnStage === 'DECISION_PROMPT'
                            ? 'กำลังตัดสินใจว่าจะชี้ตัวคนร้ายหรือข้ามคิว'
                            : state.turnStage === 'WAITING_VERDICT'
                              ? 'กำลังรอนักนิติวิทยาศาสตร์ตัดสิน [ใช่ / ไม่ใช่]'
                              : isMySpeakerTurn
                                ? 'ถึงตาของคุณวิเคราะห์แล้ว!'
                                : 'กำลังถึงคิววิเคราะห์'}
                      </span>
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-white truncate mt-0.5">
                      กำลังถึงคิววิเคราะห์ของ: {state.currentSpeakerName}
                      {isMySpeakerTurn ? ' (คุณ)' : ''}
                    </h2>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {state.timerEndsAt && (
                    <div className="text-right">
                      <div className="text-[10px] text-slate-400">
                        {state.turnStage === 'SOLVE_PICKING'
                          ? 'เวลาชี้ตัว'
                          : 'เวลาคิวนี้'}
                      </div>
                      <div
                        className={`font-mono-num text-xl font-bold leading-none mt-0.5 ${
                          secondsLeft <= 10 ? 'text-rose-400' : 'text-amber-300'
                        }`}
                      >
                        {secondsLeft}s
                      </div>
                    </div>
                  )}

                  {isMySpeakerTurn && state.turnStage === 'SPEAKING' && (
                    <button
                      type="button"
                      onClick={onFinishTurn}
                      className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      ข้าม / จบการวิเคราะห์
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Suspects Grid (Each player's 4 Blue Means + 4 Red Evidence Cards) */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {suspects.map((player) => {
                const isSelf = player.token === state.selfToken;
                const isCurrentSpeaker =
                  state.phase === 'INVESTIGATION' &&
                  state.currentSpeakerToken === player.token;
                const isWitnessSuspect =
                  roleVisible &&
                  myRole === 'witness' &&
                  (state.secret.witnessSuspectTokens ?? []).includes(
                    player.token
                  );
                const isKnownMurderer =
                  roleVisible &&
                  (myRole === 'forensic' ||
                    myRole === 'murderer' ||
                    myRole === 'accomplice') &&
                  state.secret.murdererToken === player.token;

                return (
                  <article
                    key={player.token}
                    className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                      isCurrentSpeaker
                        ? 'bg-[#171E2E]/96 border-amber-400/75 ring-1 ring-amber-400/35'
                        : isKnownMurderer
                          ? 'bg-[#191118]/92 border-rose-500/45'
                          : isWitnessSuspect
                            ? 'bg-[#1A1610]/92 border-amber-500/45'
                            : isSelf
                              ? 'bg-[#121A2A]/95 border-sky-500/35'
                              : 'bg-[#121723]/92 border-white/10'
                    }`}
                  >
                    {/* Player Card Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PoliceBadgeSvg active={player.hasBadge} size={22} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-sm font-bold text-white truncate">
                            <span>{player.nickname}</span>
                            {isSelf && (
                              <span className="text-xs font-normal text-sky-300">
                                (คุณ)
                              </span>
                            )}
                            {isCurrentSpeaker && (
                              <span className="text-xs font-semibold text-amber-300">
                                · กำลังวิเคราะห์
                              </span>
                            )}
                            {isKnownMurderer && (
                              <span className="text-xs font-semibold text-rose-400">
                                · ฆาตกร
                              </span>
                            )}
                            {isWitnessSuspect && (
                              <span className="text-xs font-semibold text-amber-300">
                                · กลุ่มคนร้าย
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-1.5 truncate">
                            {player.isBot ? (
                              <span>
                                AI · {player.personalityLabel ?? 'บอทสืบสวน'}
                              </span>
                            ) : player.isBotControlled ? (
                              <span className="text-amber-300">
                                หลุดการเชื่อมต่อ · AI Takeover
                              </span>
                            ) : (
                              <span>ผู้เล่นจริง</span>
                            )}
                            {player.isReady &&
                              state.phase === 'INVESTIGATION' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-emerald-400">
                                    พร้อมข้ามรอบ
                                  </span>
                                </>
                              )}
                          </div>
                        </div>
                      </div>

                      {state.phase === 'INVESTIGATION' &&
                        self &&
                        !isForensic &&
                        self.hasBadge && (
                          <button
                            type="button"
                            onClick={() => openSolveForSuspect(player.token)}
                            className="px-2.5 py-1 rounded-md bg-white/5 hover:bg-amber-500/20 border border-white/10 hover:border-amber-400/50 text-[11px] font-semibold text-slate-200 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
                          >
                            ไขคดีคนนี้
                          </button>
                        )}
                    </div>

                    {/* Cards Layout: Mobile Side-by-Side (Means Left / Evidence Right) + Desktop 4-across Rows */}
                    <div className="grid grid-cols-2 sm:grid-cols-1 gap-2 sm:gap-2">
                      {/* Blue Means Column (Mobile) / 4-col Row (Desktop) */}
                      <div className="space-y-1.5 sm:space-y-0 sm:grid sm:grid-cols-4 sm:gap-1.5">
                        <div className="sm:hidden text-[11px] font-bold text-sky-300 px-0.5">
                          อาวุธ (สีฟ้า)
                        </div>
                        {player.meansCards.map((card) => {
                          const mark = cardMarks[card.id] ?? 'none';
                          const isSol = showSolutionHighlight(
                            player.token,
                            card.id,
                            'means'
                          );
                          const zoomPayload = {
                            ownerName: player.nickname,
                            kind: 'means' as const,
                            card,
                            isSolution: isSol,
                          };
                          return (
                            <div
                              key={card.id}
                              onTouchStart={() => startLongPressZoom(zoomPayload)}
                              onTouchEnd={cancelLongPressZoom}
                              onTouchMove={cancelLongPressZoom}
                              className={`relative min-h-[54px] sm:min-h-[48px] rounded-lg border transition-all flex items-stretch ${
                                isSol
                                  ? 'bg-sky-900/65 border-amber-400 border-l-[3px] border-l-amber-400 ring-1 ring-amber-400/60'
                                  : mark === 'suspect'
                                    ? 'bg-sky-800/50 border-amber-400/80 border-l-[3px] border-l-sky-300'
                                    : mark === 'ruled_out'
                                      ? 'bg-[#0A0E17] border-white/5 opacity-35'
                                      : 'card-weapon-blue'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => cycleCardMark(card.id)}
                                title="แตะเพื่อทำเครื่องหมาย (น่าสงสัย / ตัดช้อยส์)"
                                className="flex-1 p-2 text-left flex flex-col justify-between gap-1 min-w-0"
                              >
                                <div className="flex items-center justify-between w-full pr-5">
                                  <MeansIconSvg category={card.category} />
                                  {mark === 'suspect' && (
                                    <span className="text-xs font-bold text-amber-300">
                                      ★
                                    </span>
                                  )}
                                  {mark === 'ruled_out' && (
                                    <span className="text-[11px] font-bold text-slate-400">
                                      ✕
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`text-sm sm:text-xs font-medium leading-snug text-sky-100 break-words ${
                                    mark === 'ruled_out' ? 'line-through' : ''
                                  }`}
                                >
                                  {card.name}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  soundFx.play('click');
                                  setZoomedCard(zoomPayload);
                                }}
                                aria-label={`ขยายการ์ด ${card.name}`}
                                className="absolute top-1 right-1 w-6 h-6 rounded flex items-center justify-center text-sky-300/70 hover:text-white hover:bg-white/10"
                              >
                                <Search className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      {/* Red Evidence Column (Mobile) / 4-col Row (Desktop) */}
                      <div className="space-y-1.5 sm:space-y-0 sm:grid sm:grid-cols-4 sm:gap-1.5">
                        <div className="sm:hidden text-[11px] font-bold text-rose-300 px-0.5">
                          หลักฐาน (สีแดง)
                        </div>
                        {player.evidenceCards.map((card) => {
                          const mark = cardMarks[card.id] ?? 'none';
                          const isSol = showSolutionHighlight(
                            player.token,
                            card.id,
                            'evidence'
                          );
                          const zoomPayload = {
                            ownerName: player.nickname,
                            kind: 'evidence' as const,
                            card,
                            isSolution: isSol,
                          };
                          return (
                            <div
                              key={card.id}
                              onTouchStart={() => startLongPressZoom(zoomPayload)}
                              onTouchEnd={cancelLongPressZoom}
                              onTouchMove={cancelLongPressZoom}
                              className={`relative min-h-[54px] sm:min-h-[48px] rounded-lg border transition-all flex items-stretch ${
                                isSol
                                  ? 'bg-rose-900/65 border-amber-400 border-l-[3px] border-l-amber-400 ring-1 ring-amber-400/60'
                                  : mark === 'suspect'
                                    ? 'bg-rose-800/50 border-amber-400/80 border-l-[3px] border-l-rose-300'
                                    : mark === 'ruled_out'
                                      ? 'bg-[#120A0E] border-white/5 opacity-35'
                                      : 'card-evidence-red'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => cycleCardMark(card.id)}
                                title="แตะเพื่อทำเครื่องหมาย (น่าสงสัย / ตัดช้อยส์)"
                                className="flex-1 p-2 text-left flex flex-col justify-between gap-1 min-w-0"
                              >
                                <div className="flex items-center justify-between w-full pr-5">
                                  <EvidenceIconSvg category={card.category} />
                                  {mark === 'suspect' && (
                                    <span className="text-xs font-bold text-amber-300">
                                      ★
                                    </span>
                                  )}
                                  {mark === 'ruled_out' && (
                                    <span className="text-[11px] font-bold text-slate-400">
                                      ✕
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`text-sm sm:text-xs font-medium leading-snug text-rose-100 break-words ${
                                    mark === 'ruled_out' ? 'line-through' : ''
                                  }`}
                                >
                                  {card.name}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  soundFx.play('click');
                                  setZoomedCard(zoomPayload);
                                }}
                                aria-label={`ขยายการ์ด ${card.name}`}
                                className="absolute top-1 right-1 w-6 h-6 rounded flex items-center justify-center text-rose-300/70 hover:text-white hover:bg-white/10"
                              >
                                <Search className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Solve Attempts History */}
            {state.solveAttempts.length > 0 && (
              <section className="rounded-xl bg-[#111622]/95 border border-white/10 p-4 space-y-2">
                <h3 className="text-xs font-bold text-slate-300">
                  ประวัติการใช้ตราตำรวจไขคดี ({state.solveAttempts.length})
                </h3>
                <div className="space-y-1.5">
                  {state.solveAttempts.map((a) => (
                    <div
                      key={a.id}
                      className="text-xs flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 border-b border-white/5 last:border-b-0"
                    >
                      <span className="font-mono-num text-slate-500">
                        รอบ {a.round}
                      </span>
                      <span className="font-semibold text-white">
                        {a.guesserName}
                      </span>
                      <span className="text-slate-400">ชี้ตัว</span>
                      <span className="font-semibold text-amber-300">
                        {a.suspectName}
                      </span>
                      <span className="text-sky-300">[{a.meansCard.name}]</span>
                      <span className="text-rose-300">
                        [{a.evidenceCard.name}]
                      </span>
                      <span
                        className={
                          a.correct
                            ? 'text-emerald-400 font-bold'
                            : 'text-rose-400 font-semibold'
                        }
                      >
                        — {a.correct ? 'ถูกต้อง!' : 'ผิดพลาด'}
                      </span>
                      {a.partialHint && (
                        <span className="text-amber-300">({a.partialHint})</span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </main>

        {/* ----------------------------------------------------------------- */}
        {/* RIGHT COLUMN: REAL-TIME CASE DISCUSSION & AI CHAT                 */}
        {/* ----------------------------------------------------------------- */}
        <aside
          className={`${
            mobileTab === 'chat' ? 'flex' : 'hidden'
          } lg:flex flex-col w-full lg:w-[330px] xl:w-[360px] shrink-0 border-l border-white/10 bg-[#0F141F]/94 overflow-hidden`}
        >
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between shrink-0">
            <h2 className="font-display text-sm font-bold text-white">
              ห้องอภิปรายคดี
            </h2>
            <span className="text-[11px] text-slate-400 font-mono-num">
              {state.chat.length} ข้อความ
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 text-sm">
            {state.chat.map((m) => {
              if (m.kind === 'system') {
                return (
                  <div
                    key={m.id}
                    className="text-xs text-slate-400 py-1.5 border-b border-white/6 leading-relaxed"
                  >
                    {m.text}
                  </div>
                );
              }
              if (m.kind === 'event') {
                return (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/35 text-xs text-amber-200 leading-relaxed"
                  >
                    <strong className="text-amber-300">{m.senderName}: </strong>
                    {m.text}
                  </div>
                );
              }
              if (m.kind === 'solve') {
                return (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-lg bg-rose-950/35 border border-rose-500/35 text-xs text-rose-100 leading-relaxed"
                  >
                    <strong className="text-amber-300">{m.senderName} </strong>
                    {m.text}
                  </div>
                );
              }
              if (m.kind === 'ai_error') {
                return (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-lg bg-slate-900 border border-amber-500/30 text-xs text-amber-200"
                  >
                    {m.text}
                  </div>
                );
              }

              const isMe = m.senderToken === state.selfToken;
              return (
                <div
                  key={m.id}
                  className={`p-2.5 rounded-lg border ${
                    isMe
                      ? 'bg-sky-950/35 border-sky-500/25'
                      : 'bg-[#151C2B] border-white/8'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                    <span
                      className={`font-semibold ${
                        isMe ? 'text-sky-300' : 'text-amber-300'
                      }`}
                    >
                      {m.senderName}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {m.isAiTakeover
                        ? 'AI แทนชั่วคราว'
                        : m.isBot
                          ? 'AI'
                          : 'ผู้เล่น'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-100 leading-relaxed break-words">
                    {m.text}
                  </p>
                </div>
              );
            })}

            {state.typingBotName && (
              <div className="text-xs text-sky-300/90 px-2 py-1">
                {state.typingBotName} กำลังวิเคราะห์และพิมพ์ข้อความ...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Quick Analysis Chips & Mention Strip (Horizontal Swipeable for Mobile) */}
          {!isForensic &&
            (state.phase === 'INVESTIGATION' ||
              state.phase === 'PRE_ANALYSIS_REVIEW') && (
              <div className="px-3 pt-2 pb-1.5 border-t border-white/8 space-y-1.5 bg-[#0D121C] shrink-0">
                <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap no-scrollbar">
                  {QUICK_ANALYSIS_CHIPS.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      onClick={() => onSendChat(phrase)}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-xs font-medium text-sky-200 whitespace-nowrap shrink-0 transition-colors"
                    >
                      {phrase}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap no-scrollbar">
                  {suspects.map((s) => (
                    <button
                      key={s.token}
                      type="button"
                      onClick={() =>
                        setChatInput((prev) =>
                          prev ? `${prev} ${s.nickname} ` : `${s.nickname} `
                        )
                      }
                      className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-xs text-slate-300 whitespace-nowrap shrink-0 transition-colors"
                    >
                      @{s.nickname}
                    </button>
                  ))}
                </div>
              </div>
            )}

          {/* Chat Input (16px text-base prevents iOS Safari auto-zoom) */}
          <form
            onSubmit={handleChatSubmit}
            className="p-3 border-t border-white/10 bg-[#0D121C] flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              maxLength={240}
              disabled={isForensic}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onFocus={() => {
                setTimeout(() => {
                  chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
                }, 160);
              }}
              placeholder={
                isForensic
                  ? 'นักนิติวิทยาศาสตร์ห้ามสนทนา (ใช้กระสุนไม้เท่านั้น)'
                  : 'วิเคราะห์เบาะแส หรือซักถามผู้ต้องสงสัย...'
              }
              className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#090D14] border border-white/12 text-base sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isForensic || !chatInput.trim()}
              className="w-11 h-11 rounded-lg bg-sky-600 hover:bg-sky-500 text-white flex items-center justify-center transition-colors disabled:opacity-35 shrink-0"
              aria-label="ส่งข้อความ"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      </div>

      {/* =================================================================== */}
      {/* FIXED MOBILE BOTTOM NAVIGATION BAR (ONE-HANDED THUMB CONTROLS)      */}
      {/* =================================================================== */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="relative z-20 lg:hidden shrink-0 bg-[#0C101A]/98 border-t border-white/12 px-1.5 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] grid grid-cols-4 gap-1"
      >
        <button
          type="button"
          onClick={() => switchMobileTab('board')}
          className={`relative min-h-[54px] rounded-xl flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
            mobileTab === 'board'
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Layers className="w-5 h-5" />
          <span>เบาะแสนิติ</span>
          {unreadBoardUpdate && (
            <span className="absolute top-1.5 right-3 px-1.5 py-0.5 rounded-full bg-rose-600 text-[9px] font-bold text-white leading-none">
              ใหม่
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => switchMobileTab('players')}
          className={`relative min-h-[54px] rounded-xl flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
            mobileTab === 'players'
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Users className="w-5 h-5" />
          <span>การ์ดทุกคน</span>
        </button>

        <button
          type="button"
          onClick={() => switchMobileTab('chat')}
          className={`relative min-h-[54px] rounded-xl flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
            mobileTab === 'chat'
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MessageSquare className="w-5 h-5" />
          <span>ห้องแชท</span>
          {unreadChatCount > 0 && (
            <span className="absolute top-1 right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-[10px] font-mono-num font-bold text-white flex items-center justify-center leading-none">
              {unreadChatCount}
            </span>
          )}
        </button>

        <button
          type="button"
          disabled={!canUseSolveNow}
          onClick={() => openSolveForSuspect(suspects[0]?.token ?? '')}
          className={`min-h-[54px] rounded-xl flex flex-col items-center justify-center gap-1 text-[11px] font-bold transition-colors ${
            canUseSolveNow
              ? 'bg-amber-500 text-slate-950 active:scale-[0.98]'
              : 'bg-white/5 text-slate-500 opacity-55 cursor-not-allowed'
          }`}
        >
          <Crosshair className="w-5 h-5" />
          <span>ชี้ตัวคนร้าย</span>
        </button>
      </nav>

      {/* =================================================================== */}
      {/* OVERLAYS & MODALS                                                   */}
      {/* =================================================================== */}
      <SecretRoleModal
        open={roleModalOpen}
        state={state}
        onClose={() => setRoleModalOpen(false)}
      />

      <CardZoomModal
        item={zoomedCard}
        mark={zoomedCard ? (cardMarks[zoomedCard.card.id] ?? 'none') : 'none'}
        onSetMark={(next) => {
          if (zoomedCard) setExactCardMark(zoomedCard.card.id, next);
        }}
        onClose={() => setZoomedCard(null)}
      />

      <NightPhaseOverlay
        state={state}
        secondsLeft={secondsLeft}
        onMurdererSelect={onMurdererSelect}
        onSendNightSecretChat={onSendNightSecretChat}
      />

      <SpeakerDecisionModal
        state={state}
        secondsLeft={secondsLeft}
        onDecision={onSpeakerDecision}
      />

      <SolveModal
        open={solveOpen || isMySolvePicking}
        state={state}
        secondsLeft={secondsLeft}
        isTimedTurnSolve={isMySolvePicking}
        initialSuspectToken={solvePreSuspect}
        initialMeansId={solvePreMeans}
        initialEvidenceId={solvePreEvidence}
        onClose={() => {
          setSolveOpen(false);
          if (isMySolvePicking) {
            onCancelSolvePicking();
          }
        }}
        onSubmitSolve={(sToken, mId, eId) => {
          onSubmitSolve(sToken, mId, eId);
          setSolveOpen(false);
        }}
      />

      <ForensicJudgeModal
        state={state}
        secondsLeft={secondsLeft}
        onSubmitVerdict={onForensicVerdict}
      />

      <VerdictAnnouncementOverlay state={state} />

      <WitnessHuntModal
        state={state}
        secondsLeft={secondsLeft}
        onPickWitness={onPickWitness}
      />

      <WitnessShotAnimationOverlay state={state} />

      <GameOverModal state={state} onPlayAgain={onPlayAgain} />
    </div>
  );
}
