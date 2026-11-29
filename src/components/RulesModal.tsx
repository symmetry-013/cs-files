import React, { useState, useEffect } from 'react';
import {
  X,
  Crosshair,
  ShieldCheck,
  RotateCcw,
  Moon,
  CheckCircle2,
  AlertTriangle,
  Gavel,
  MessageSquareQuote,
  Clock,
  SkipForward,
  Mic,
  EyeOff,
  Star,
  Ban,
  Lock,
  Send,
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
} from './SvgAssets.tsx';

// ============================================================================
// 1. STAGE 1: NIGHT PHASE — MURDERER SELECTION (60s) + SECRET ACCOMPLICE CHAT
// ============================================================================
export function NightPhaseOverlay({
  state,
  secondsLeft,
  onMurdererSelect,
  onSendNightSecretChat,
}: {
  state: ClientGameState;
  secondsLeft: number;
  onMurdererSelect: (meansId: string, evidenceId: string) => void;
  onSendNightSecretChat: (text: string) => void;
}) {
  const [selectedMeans, setSelectedMeans] = useState<string>('');
  const [selectedEvidence, setSelectedEvidence] = useState<string>('');
  const [secretInput, setSecretInput] = useState('');

  const self = state.players.find((p) => p.token === state.selfToken);
  const myRole = state.secret.myRole;
  const roleInfo = myRole ? ROLE_METADATA[myRole] : null;
  const hasAccomplice =
    (state.secret.accompliceNames?.length ?? 0) > 0 || myRole === 'accomplice';

  useEffect(() => {
    if (state.phase === 'NIGHT') {
      setSelectedMeans('');
      setSelectedEvidence('');
      setSecretInput('');
    }
  }, [state.phase]);

  if (state.phase !== 'NIGHT') return null;

  const handleSendSecret = (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretInput.trim()) return;
    onSendNightSecretChat(secretInput);
    setSecretInput('');
  };

  const secretChatBox = (myRole === 'murderer' || myRole === 'accomplice') &&
    hasAccomplice && (
      <div className="rounded-xl bg-[#180D14] border border-rose-500/35 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-rose-200">
          <span className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-rose-400" />
            ช่องแชทลับ (ฆาตกร ↔ ผู้สมรู้ร่วมคิดเท่านั้น)
          </span>
          <span className="text-[11px] text-rose-300/80">
            นิติเวชและนักสืบมองไม่เห็น
          </span>
        </div>

        <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
          {state.nightSecretChat.length === 0 ? (
            <div className="text-xs text-slate-400">
              ยังไม่มีข้อความลับ — ปรึกษากันได้เลยว่าจะเลือกอาวุธสีฟ้ากับหลักฐานสีแดงใบไหน
            </div>
          ) : (
            state.nightSecretChat.map((m) => (
              <div
                key={m.id}
                className="text-xs rounded-lg bg-rose-950/60 border border-rose-500/20 px-2.5 py-1.5"
              >
                <span className="font-semibold text-rose-300">
                  {m.senderName}:{' '}
                </span>
                <span className="text-slate-100">{m.text}</span>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSendSecret} className="flex items-center gap-2">
          <input
            type="text"
            value={secretInput}
            onChange={(e) => setSecretInput(e.target.value)}
            maxLength={220}
            placeholder="พิมพ์คุยแผนลับกับคู่หู..."
            className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#0D090E] border border-rose-500/30 text-base sm:text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-400"
          />
          <button
            type="submit"
            disabled={!secretInput.trim()}
            className="min-h-[40px] px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            ส่ง
          </button>
        </form>
      </div>
    );

  return (
    <div className="fixed inset-0 z-40 bg-[#05070C]/94 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-t-2xl sm:rounded-xl bg-[#111622] border-t sm:border border-white/15 shadow-2xl p-5 sm:p-7 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-7 space-y-5 my-auto max-h-[94dvh] overflow-y-auto animate-sheet-up">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {myRole && <RoleArtBadge role={myRole} size="md" />}
            <div className="min-w-0">
              <div className="text-xs text-amber-400 font-semibold flex items-center gap-1.5">
                <Moon className="w-3.5 h-3.5 shrink-0" />
                ขั้นตอนที่ 1/2 · ฆาตกรเลือกอาวุธและหลักฐาน (60 วินาที)
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white mt-0.5">
                บทบาทของคุณ: {roleInfo?.nameTh ?? 'กำลังแจกบทบาท'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {roleInfo?.objective}
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[11px] text-slate-400">เวลาที่เหลือ</div>
            <div
              className={`font-mono-num text-xl font-bold ${
                secondsLeft <= 10 ? 'text-rose-400' : 'text-amber-300'
              }`}
            >
              {secondsLeft}s
            </div>
          </div>
        </div>

        {myRole === 'murderer' && self ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-lg bg-rose-950/35 border border-rose-500/30 text-sm text-rose-100">
              เลือก <strong className="text-sky-300">การ์ดอาวุธ (สีฟ้า) 1 ใบ</strong>{' '}
              และ <strong className="text-rose-300">การ์ดหลักฐาน (สีแดง) 1 ใบ</strong>{' '}
              เพื่อส่งต่อให้นิติเวชวางเบาะแสในขั้นตอนที่ 2
              {state.secret.accompliceNames &&
                state.secret.accompliceNames.length > 0 && (
                  <div className="text-xs text-rose-300 mt-1">
                    ผู้สมรู้ร่วมคิดของคุณ:{' '}
                    <strong>{state.secret.accompliceNames.join(', ')}</strong>
                  </div>
                )}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-sky-300">
                1. เลือกการ์ดอาวุธ (สีฟ้า · Blue Card)
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {self.meansCards.map((c) => {
                  const active = selectedMeans === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedMeans(c.id)}
                      className={`min-h-[52px] p-3 rounded-lg border text-left flex items-center gap-2.5 transition-all ${
                        active
                          ? 'bg-sky-600/35 border-sky-300 ring-1 ring-sky-300/70 text-white shadow-sm'
                          : 'card-weapon-blue text-sky-100'
                      }`}
                    >
                      <MeansIconSvg category={c.category} />
                      <span className="text-sm font-medium">{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-rose-300">
                2. เลือกการ์ดหลักฐาน (สีแดง · Red Card)
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {self.evidenceCards.map((c) => {
                  const active = selectedEvidence === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedEvidence(c.id)}
                      className={`min-h-[52px] p-3 rounded-lg border text-left flex items-center gap-2.5 transition-all ${
                        active
                          ? 'bg-rose-600/35 border-rose-300 ring-1 ring-rose-300/70 text-white shadow-sm'
                          : 'card-evidence-red text-rose-100'
                      }`}
                    >
                      <EvidenceIconSvg category={c.category} />
                      <span className="text-sm font-medium">{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {secretChatBox}

            <button
              type="button"
              disabled={!selectedMeans || !selectedEvidence}
              onClick={() => onMurdererSelect(selectedMeans, selectedEvidence)}
              className="w-full min-h-[52px] py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display font-bold text-sm transition-colors disabled:opacity-40"
            >
              ยืนยันการ์ดอาวุธ (สีฟ้า) + หลักฐาน (สีแดง) → ไปขั้นตอนที่ 2
            </button>
          </div>
        ) : myRole === 'forensic' ? (
          <div className="p-5 rounded-xl bg-sky-950/35 border border-sky-500/35 space-y-2.5">
            <div className="text-base text-sky-200 font-bold">
              กำลังรอฆาตกรเลือกอาวุธ (สีฟ้า) และหลักฐาน (สีแดง)...
            </div>
            <div className="text-sm text-white">
              ฆาตกรตัวจริงในคดีนี้คือ:{' '}
              <strong className="text-rose-300">
                {state.secret.murdererName}
              </strong>
              {state.secret.accompliceNames &&
                state.secret.accompliceNames.length > 0 && (
                  <span className="text-xs text-slate-300 ml-2">
                    · ผู้สมรู้ร่วมคิด: {state.secret.accompliceNames.join(', ')}
                  </span>
                )}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed pt-1">
              ในช่วงขั้นตอนที่ 1 นี้คุณยังไม่สามารถวางเบาะแสได้ ทันทีที่ฆาตกรเลือกการ์ดครบทั้ง 2 ใบ ระบบจะส่งเฉลยให้คุณเห็นและเปิดขั้นตอนที่ 2 (เวลา 60 วินาที) เพื่อให้คุณวางแผ่นป้ายเบาะแสทันที
            </p>
          </div>
        ) : myRole === 'accomplice' ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-rose-950/35 border border-rose-500/35 space-y-2">
              <div className="text-base text-rose-200 font-bold">
                กำลังรอฆาตกรเลือกอาวุธ (สีฟ้า) และหลักฐาน (สีแดง)...
              </div>
              <div className="text-sm text-white">
                ฆาตกรที่คุณต้องปกป้องคือ:{' '}
                <strong className="text-rose-300">
                  {state.secret.murdererName}
                </strong>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                คุณสามารถพิมพ์แชทลับด้านล่างคุยกับฆาตกรได้ทันที ทันทีที่ฆาตกรยืนยันการ์ดทั้ง 2 ใบ เฉลยทั้งหมดจะปรากฏให้คุณเห็นเพื่อช่วยเบี่ยงประเด็นหลอกฝั่งสืบสวน
              </p>
            </div>
            {secretChatBox}
          </div>
        ) : myRole === 'witness' ? (
          <div className="p-5 rounded-xl bg-amber-950/35 border border-amber-500/35 space-y-2">
            <div className="text-base font-bold text-white">
              กำลังรอฆาตกรเลือกอาวุธ (สีฟ้า) และหลักฐาน (สีแดง)...
            </div>
            <div className="text-sm text-amber-200 font-semibold">
              รายชื่อผู้ต้องสงสัย 2 คนที่คุณเห็นในคืนเกิดเหตุ:{' '}
              {(state.secret.witnessSuspectNames ?? []).join(' และ ')}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              2 คนนี้คือทีมคนร้าย (ฆาตกรและผู้สมรู้ร่วมคิด สลับลำดับ) แต่คุณไม่รู้ว่าใครคือฆาตกรตัวจริงและไม่รู้ไพ่คำตอบ — ห้ามพูดเปิดเผยว่าตัวเองเป็นพยานเด็ดขาด!
            </p>
          </div>
        ) : (
          <div className="p-6 rounded-xl bg-[#0B0F18] border border-white/10 text-center space-y-2">
            <div className="text-base font-bold text-slate-100">
              กำลังรอฆาตกรเลือกอาวุธ (สีฟ้า) และหลักฐาน (สีแดง)...
            </div>
            <p className="text-xs text-slate-400">
              หลับตาทั้งหมด... เมื่อฆาตกรลงมือเสร็จ นิติเวชจะเริ่มวางแผ่นป้ายเบาะแสในขั้นตอนที่ 2
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 1.5. POST-SPEECH DECISION MODAL (ONLY FOR ACTIVE SPEAKER AFTER SPEAKING)
// ============================================================================
export function SpeakerDecisionModal({
  state,
  secondsLeft,
  onDecision,
}: {
  state: ClientGameState;
  secondsLeft: number;
  onDecision: (action: 'skip' | 'solve') => void;
}) {
  const self = state.players.find((p) => p.token === state.selfToken);
  if (
    state.phase !== 'INVESTIGATION' ||
    state.turnStage !== 'DECISION_PROMPT' ||
    state.currentSpeakerToken !== state.selfToken ||
    !self ||
    self.isForensic ||
    !self.hasBadge
  ) {
    return null;
  }

  const canSolve = true;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl bg-[#121824] border-t sm:border border-amber-500/45 shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 animate-sheet-up">
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-300 shrink-0">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-amber-300 font-semibold">
                จบคิววิเคราะห์ของคุณแล้ว · รอบ {state.round}/{state.maxRounds}
              </div>
              <h2 className="font-display text-lg font-bold text-white mt-0.5">
                คุณต้องการชี้ตัวคนร้ายเลยหรือไม่?
              </h2>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[11px] text-slate-400">ตัดสินใจใน</div>
            <div className="font-mono-num text-xl font-bold text-amber-300">
              {secondsLeft}s
            </div>
          </div>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          หากเลือกชี้ตัว ระบบจะหยุดคิวผู้เล่นและให้เวลาคุณ{' '}
          <strong className="text-amber-300">30 วินาที</strong>{' '}
          ในการเลือก [ผู้ต้องสงสัย + เครื่องมือสังหาร + หลักฐานสำคัญ] ส่งให้นักนิติวิทยาศาสตร์ตัดสิน (ตราตำรวจใช้ได้ 1 ครั้งต่อเกม)
        </p>

        <div className="space-y-3">
          <button
            type="button"
            disabled={!canSolve}
            onClick={() => onDecision('solve')}
            className="w-full min-h-[52px] py-3.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] text-slate-950 font-display font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-all disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <PoliceBadgeSvg active={canSolve} size={22} />
            ชี้ตัวคนร้ายพร้อมหลักฐานเลย (30 วินาที)
          </button>

          {!canSolve && (
            <div className="text-xs text-rose-300 text-center">
              คุณใช้สิทธิ์ตราตำรวจไปแล้วในเกมนี้ จึงไม่สามารถชี้ตัวคนร้ายได้อีก
            </div>
          )}

          <button
            type="button"
            onClick={() => onDecision('skip')}
            className="w-full min-h-[50px] py-3 px-4 rounded-xl bg-white/8 hover:bg-white/14 active:scale-[0.99] border border-white/15 text-slate-100 font-semibold text-sm flex items-center justify-center gap-2 transition-all"
          >
            <SkipForward className="w-4 h-4 text-sky-300" />
            ข้าม (ให้คนถัดไปวิเคราะห์ต่อ)
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. POLICE BADGE SOLVE MODAL (MOBILE BOTTOM-SHEET + 30s COUNTDOWN)
// ============================================================================
export function SolveModal({
  open,
  state,
  secondsLeft,
  isTimedTurnSolve,
  initialSuspectToken,
  initialMeansId,
  initialEvidenceId,
  onClose,
  onSubmitSolve,
}: {
  open: boolean;
  state: ClientGameState;
  secondsLeft: number;
  isTimedTurnSolve: boolean;
  initialSuspectToken: string;
  initialMeansId: string;
  initialEvidenceId: string;
  onClose: () => void;
  onSubmitSolve: (
    suspectToken: string,
    meansId: string,
    evidenceId: string
  ) => void;
}) {
  const suspects = state.players.filter((p) => !p.isForensic);
  const [suspectToken, setSuspectToken] = useState(initialSuspectToken);
  const [meansId, setMeansId] = useState(initialMeansId);
  const [evidenceId, setEvidenceId] = useState(initialEvidenceId);

  useEffect(() => {
    if (open) {
      const validSuspect =
        suspects.find((s) => s.token === initialSuspectToken)?.token ??
        suspects[0]?.token ??
        '';
      setSuspectToken(validSuspect);
      setMeansId(initialMeansId);
      setEvidenceId(initialEvidenceId);
    }
  }, [open, initialSuspectToken, initialMeansId, initialEvidenceId]);

  if (!open) return null;

  const chosenSuspect = suspects.find((s) => s.token === suspectToken);
  const solvePct = Math.max(0, Math.min(100, (secondsLeft / 30) * 100));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/82 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-[#121824] border-t sm:border border-amber-500/45 shadow-2xl overflow-hidden animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/10 bg-[#0D121D] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <PoliceBadgeSvg active={true} size={26} />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white truncate">
                {isTimedTurnSolve
                  ? 'เลือกหลักฐานชี้ตัวคนร้าย (30 วินาที)'
                  : 'ยื่นตราตำรวจเพื่อไขคดี'}
              </h2>
              <p className="text-xs text-amber-300/90 truncate">
                {isTimedTurnSolve
                  ? 'หมดเวลาหรือยกเลิก = สละสิทธิ์รอบนี้ (ไม่เสียตรา)'
                  : 'ส่งคำให้การให้นิติเวชตัดสิน [ใช่ / ไม่ใช่]'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isTimedTurnSolve && (
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-mono-num text-sm font-bold ${
                  secondsLeft <= 10
                    ? 'bg-rose-950/70 border-rose-500/60 text-rose-300'
                    : 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {secondsLeft}s
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"
              aria-label="ปิดหน้าต่าง"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {isTimedTurnSolve && (
          <div className="h-1.5 w-full bg-white/10 shrink-0">
            <div
              className={`h-full transition-all duration-300 ${
                secondsLeft <= 10 ? 'bg-rose-500' : 'bg-amber-400'
              }`}
              style={{ width: `${solvePct}%` }}
            />
          </div>
        )}

        <div className="p-4 sm:p-5 space-y-5 flex-1 overflow-y-auto">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-300">
              1. เลือกผู้ต้องสงสัยที่คิดว่าเป็นฆาตกร
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {suspects.map((s) => (
                <button
                  key={s.token}
                  type="button"
                  onClick={() => {
                    setSuspectToken(s.token);
                    setMeansId('');
                    setEvidenceId('');
                  }}
                  className={`min-h-[46px] px-3 py-2.5 rounded-lg text-sm font-semibold border text-left truncate transition-colors ${
                    suspectToken === s.token
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-[#0B0F18] border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  {s.nickname}
                  {s.token === state.selfToken ? ' (คุณ)' : ''}
                </button>
              ))}
            </div>
          </div>

          {chosenSuspect && (
            <>
              <div className="space-y-2">
                <div className="text-xs font-semibold text-sky-300">
                  2. เครื่องมือสังหารของ {chosenSuspect.nickname} (สีน้ำเงิน)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {chosenSuspect.meansCards.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setMeansId(c.id)}
                      className={`min-h-[48px] p-2.5 rounded-lg border text-left flex items-center gap-2 transition-colors ${
                        meansId === c.id
                          ? 'bg-sky-600/35 border-sky-400 text-white'
                          : 'bg-[#0C1424] border-sky-500/25 text-slate-200 hover:border-sky-400/60'
                      }`}
                    >
                      <MeansIconSvg category={c.category} />
                      <span className="text-sm font-medium leading-tight">
                        {c.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-rose-300">
                  3. หลักฐานสำคัญของ {chosenSuspect.nickname} (สีแดง)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {chosenSuspect.evidenceCards.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setEvidenceId(c.id)}
                      className={`min-h-[48px] p-2.5 rounded-lg border text-left flex items-center gap-2 transition-colors ${
                        evidenceId === c.id
                          ? 'bg-rose-600/35 border-rose-400 text-white'
                          : 'bg-[#210D14] border-rose-500/25 text-slate-200 hover:border-rose-400/60'
                      }`}
                    >
                      <EvidenceIconSvg category={c.category} />
                      <span className="text-sm font-medium leading-tight">
                        {c.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#0D121D] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-medium text-slate-300 bg-white/5 hover:bg-white/10 transition-colors"
          >
            {isTimedTurnSolve ? 'ยกเลิก (สละสิทธิ์รอบนี้)' : 'ยกเลิก'}
          </button>
          <button
            type="button"
            disabled={!suspectToken || !meansId || !evidenceId}
            onClick={() => {
              onSubmitSolve(suspectToken, meansId, evidenceId);
            }}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            ส่งคำให้การให้นิติเวชตัดสิน
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 3. FORENSIC SCIENTIST JUDGE MODAL ("[ ใช่ ]" / "[ ไม่ใช่ ]")
// ============================================================================
export function ForensicJudgeModal({
  state,
  secondsLeft,
  onSubmitVerdict,
}: {
  state: ClientGameState;
  secondsLeft: number;
  onSubmitVerdict: (verdict: 'yes' | 'no') => void;
}) {
  const pending = state.pendingSolve;
  if (!pending) return null;

  const isForensic = state.secret.myRole === 'forensic';
  const murderer = state.players.find(
    (p) => p.token === state.secret.murdererToken
  );
  const truthMeans = murderer?.meansCards.find(
    (c) => c.id === state.secret.solution?.meansId
  );
  const truthEvidence = murderer?.evidenceCards.find(
    (c) => c.id === state.secret.solution?.evidenceId
  );

  // Non-Forensic players see a dramatic waiting overlay while Forensic decides
  if (!isForensic) {
    return (
      <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl bg-[#111724] border border-amber-500/40 shadow-2xl p-6 text-center space-y-4">
          <Gavel className="w-10 h-10 text-amber-400 mx-auto" />
          <div className="space-y-1">
            <div className="text-xs text-amber-300 font-semibold">
              มีการยื่นตราตำรวจไขคดี!
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              {pending.guesserName} ชี้ตัว "{pending.suspectName}"
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-left">
            <div className="p-2.5 rounded-lg bg-[#0C1526] border border-sky-500/35">
              <div className="text-[10px] text-sky-300">อาวุธที่ทาย</div>
              <div className="text-xs font-bold text-white mt-0.5">
                {pending.meansCard.name}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#220D14] border border-rose-500/35">
              <div className="text-[10px] text-rose-300">หลักฐานที่ทาย</div>
              <div className="text-xs font-bold text-white mt-0.5">
                {pending.evidenceCard.name}
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-300 animate-tension-blink">
            กำลังรอนักนิติวิทยาศาสตร์กดตัดสิน [ ใช่ ] หรือ [ ไม่ใช่ ]... ({secondsLeft}s)
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/84 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl bg-[#111724] border-t sm:border border-sky-400/50 shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 animate-sheet-up">
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300 shrink-0">
              <Gavel className="w-6 h-6" />
            </div>
            <div>
              <div className="text-xs text-sky-300 font-semibold">
                คำตัดสินของนิติเวช · Forensic Verdict
              </div>
              <h2 className="font-display text-lg font-bold text-white">
                {pending.guesserName} ขอใช้สิทธิ์ชี้ตัวคนร้าย!
              </h2>
            </div>
          </div>
          <span className="font-mono-num text-xl font-bold text-amber-300 shrink-0">
            {secondsLeft}s
          </span>
        </div>

        {/* Comparison: Guesser's Accusation vs Forensic's Pinned Truth */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="p-4 rounded-lg bg-[#161E2E] border border-white/12 space-y-2">
            <div className="text-xs font-bold text-slate-300">
              คำให้การที่ทายเข้ามา
            </div>
            <div className="text-sm text-white">
              ผู้ต้องสงสัย:{' '}
              <strong className="text-amber-300">{pending.suspectName}</strong>
            </div>
            <div className="text-sm text-sky-200">
              อาวุธ: <strong>{pending.meansCard.name}</strong>
            </div>
            <div className="text-sm text-rose-200">
              หลักฐาน: <strong>{pending.evidenceCard.name}</strong>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-[#0B1220] border border-amber-500/40 space-y-2">
            <div className="text-xs font-bold text-amber-300">
              เฉลยความจริงที่ปักหมุดไว้
            </div>
            <div className="text-sm text-white">
              ฆาตกรตัวจริง:{' '}
              <strong className="text-rose-300">
                {state.secret.murdererName}
              </strong>
            </div>
            <div className="text-sm text-sky-200">
              อาวุธจริง: <strong>{truthMeans?.name ?? '-'}</strong>
            </div>
            <div className="text-sm text-rose-200">
              หลักฐานจริง: <strong>{truthEvidence?.name ?? '-'}</strong>
            </div>
          </div>
        </div>

        <div className="text-xs sm:text-sm text-center text-slate-300">
          {pending.isActuallyCorrect
            ? 'คำตอบตรงกับความจริงทั้ง 3 อย่าง! กดปุ่ม [ ใช่ ] เพื่อประกาศผลให้ทุกคนในห้องเห็น'
            : 'คำตอบยังไม่ถูกต้องครบทั้ง 3 อย่าง! กดปุ่ม [ ไม่ใช่ ] (ห้ามใบ้ว่าผิดใบไหน)'}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            type="button"
            disabled={!pending.isActuallyCorrect}
            onClick={() => onSubmitVerdict('yes')}
            className="min-h-[54px] py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display text-lg font-bold transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          >
            [ ใช่ ] ถูกต้อง
          </button>
          <button
            type="button"
            disabled={Boolean(pending.isActuallyCorrect)}
            onClick={() => onSubmitVerdict('no')}
            className="min-h-[54px] py-3.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display text-lg font-bold transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          >
            [ ไม่ใช่ ] ผิด
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 4. FULL-SCREEN VERDICT ANNOUNCEMENT ("ใช่! (ถูกต้อง)" / "ไม่ใช่! (ผิด)")
// ============================================================================
export function VerdictAnnouncementOverlay({
  state,
}: {
  state: ClientGameState;
}) {
  const verdict = state.activeVerdict;
  if (!verdict) return null;

  const isYes = verdict.verdict === 'yes';

  return (
    <div
      className={`fixed inset-0 z-[60] flex items-center justify-center p-6 ${
        isYes
          ? 'bg-emerald-950/92'
          : 'bg-rose-950/92'
      }`}
    >
      <div className="max-w-2xl w-full text-center space-y-5 animate-verdict-stamp">
        <div
          className={`text-xs sm:text-sm font-bold tracking-[0.22em] uppercase ${
            isYes ? 'text-emerald-300' : 'text-rose-300'
          }`}
        >
          คำตัดสินจากนักนิติวิทยาศาสตร์
        </div>

        <div
          className={`font-display text-5xl sm:text-7xl font-bold tracking-wide drop-shadow-2xl ${
            isYes ? 'text-amber-300' : 'text-white'
          }`}
        >
          {isYes ? 'ใช่! (ถูกต้อง)' : 'ไม่ใช่! (ผิด)'}
        </div>

        <div
          className={`p-5 rounded-xl border ${
            isYes
              ? 'bg-black/45 border-emerald-400/50'
              : 'bg-black/45 border-rose-400/50'
          } space-y-2`}
        >
          {isYes ? (
            <>
              <div className="text-lg sm:text-2xl font-bold text-white">
                {verdict.guesserName} ชนะ! หาตัวฆาตกรเจอแล้ว
              </div>
              <div className="text-sm text-emerald-200">
                ฆาตกร: <strong>{verdict.suspectName}</strong> · อาวุธ:{' '}
                <strong>{verdict.meansName}</strong> · หลักฐาน:{' '}
                <strong>{verdict.evidenceName}</strong>
              </div>
            </>
          ) : (
            <>
              <div className="text-lg sm:text-2xl font-bold text-white">
                {verdict.guesserName} หมดสิทธิ์ในการตัดสินคดี
              </div>
              <div className="text-xs sm:text-sm text-rose-200">
                ตราตำรวจของ {verdict.guesserName} ถูกยึดแล้ว — ไม่มีการเปิดเผยว่าผิดจุดใด เกมดำเนินต่อไป...
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. WITNESS HUNT — AIMING & TENSION OVERLAY (20s + SWAYING SNIPER CROSSHAIR)
// ============================================================================
export function WitnessHuntModal({
  state,
  secondsLeft,
  onPickWitness,
}: {
  state: ClientGameState;
  secondsLeft: number;
  onPickWitness: (targetToken: string) => void;
}) {
  const [targetToken, setTargetToken] = useState('');

  if (state.phase !== 'WITNESS_HUNT') return null;

  const isMurderer = state.secret.myRole === 'murderer';
  const candidates = state.players.filter(
    (p) =>
      !p.isForensic &&
      p.token !== state.secret.murdererToken &&
      !(state.secret.accompliceTokens ?? []).includes(p.token)
  );

  return (
    <div className="fixed inset-0 z-[55] bg-[#04060A]/94 flex flex-col items-center justify-center p-4 overflow-hidden">
      {/* Dark Sniper Vignette */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at center, transparent 18%, rgba(127, 29, 29, 0.22) 60%, rgba(0, 0, 0, 0.94) 100%)',
        }}
      />

      {/* Swaying Pure SVG Sniper Crosshair Scope in Center Background */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <svg
          viewBox="0 0 360 360"
          className="w-[320px] h-[320px] sm:w-[440px] sm:h-[440px] opacity-45 animate-sniper-sway"
          aria-hidden="true"
        >
          <circle
            cx="180"
            cy="180"
            r="142"
            fill="none"
            stroke="#EF4444"
            strokeWidth="2"
          />
          <circle
            cx="180"
            cy="180"
            r="96"
            fill="none"
            stroke="#EF4444"
            strokeWidth="1"
            strokeDasharray="6 6"
          />
          <line x1="180" y1="8" x2="180" y2="152" stroke="#EF4444" strokeWidth="1.5" />
          <line x1="180" y1="208" x2="180" y2="352" stroke="#EF4444" strokeWidth="1.5" />
          <line x1="8" y1="180" x2="152" y2="180" stroke="#EF4444" strokeWidth="1.5" />
          <line x1="208" y1="180" x2="352" y2="180" stroke="#EF4444" strokeWidth="1.5" />
          {/* Rangefinder ticks */}
          <line x1="170" y1="115" x2="190" y2="115" stroke="#FCA5A5" strokeWidth="1.2" />
          <line x1="170" y1="245" x2="190" y2="245" stroke="#FCA5A5" strokeWidth="1.2" />
          <line x1="115" y1="170" x2="115" y2="190" stroke="#FCA5A5" strokeWidth="1.2" />
          <line x1="245" y1="170" x2="245" y2="190" stroke="#FCA5A5" strokeWidth="1.2" />
          <circle cx="180" cy="180" r="4" fill="#EF4444" />
        </svg>
      </div>

      {/* Foreground Tension Console (Mobile Bottom-Sheet / Desktop Centered) */}
      <div className="relative z-10 w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl bg-[#110A0E]/95 border-t sm:border border-rose-500/50 shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 mt-auto sm:mt-0 animate-sheet-up">
        <div className="flex items-start justify-between gap-3 border-b border-rose-500/25 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-rose-600/25 border border-rose-500/50 flex items-center justify-center text-rose-400 shrink-0">
              <Crosshair className="w-6 h-6" />
            </div>
            <div>
              <div className="text-xs text-rose-300 font-bold animate-tension-blink">
                ฆาตกรกำลังเล็งเป้าหมาย... ใครคือพยาน?!
              </div>
              <h2 className="font-display text-lg font-bold text-white mt-0.5">
                โอกาสสุดท้าย: ล่าสังหารพยาน
              </h2>
            </div>
          </div>
          <div className="font-mono-num text-2xl font-bold text-rose-400 shrink-0">
            {secondsLeft}s
          </div>
        </div>

        {isMurderer ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-200 leading-relaxed">
              เลือกผู้เล่นฝั่งสืบสวน 1 คนที่คุณเชื่อว่าเป็น <strong>พยานตัวจริง</strong> ภายใน{' '}
              <strong className="text-rose-300">30 วินาที</strong> หากสังหารถูกคน ทีมฆาตกรจะพลิกกลับมาชนะทันที! (หากยิงผิดคนหรือหมดเวลา จะถูกจับขึ้นศาลทันที)
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {candidates.map((c) => (
                <button
                  key={c.token}
                  type="button"
                  onClick={() => setTargetToken(c.token)}
                  className={`min-h-[50px] p-3 rounded-xl border text-sm font-semibold text-left flex items-center justify-between transition-colors ${
                    targetToken === c.token
                      ? 'bg-rose-600/40 border-rose-400 text-white'
                      : 'bg-[#0C080B] border-white/15 text-slate-200 hover:border-rose-400/60'
                  }`}
                >
                  <span className="truncate">{c.nickname}</span>
                  {targetToken === c.token && (
                    <Crosshair className="w-4 h-4 text-rose-300 shrink-0" />
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={!targetToken}
              onClick={() => onPickWitness(targetToken)}
              className="w-full min-h-[54px] py-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display font-bold text-base tracking-wide transition-colors disabled:opacity-40"
            >
              ลั่นไกสังหารเป้าหมาย!
            </button>
          </div>
        ) : (
          <div className="p-5 rounded-lg bg-black/55 border border-rose-500/25 text-center space-y-2.5">
            <div className="text-base font-bold text-rose-200 animate-tension-blink">
              ฆาตกรกำลังเล็งเป้าหมาย (30 วินาที)... ใครคือพยาน?!
            </div>
            <p className="text-xs text-slate-300">
              ผู้เล่นฝั่งสืบสวนทุกคนอยู่ในระยะสายตาของฆาตกร — หากฆาตกรยิงผิดคนหรือหมดเวลา 30 วินาที ฆาตกรจะถูกจับขึ้นศาลและฝ่ายสืบสวนชนะทันที!
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 6. FULL-SCREEN 4.5-SECOND REVEAL ANIMATION (HIT BLOOD vs MISS COURTROOM BARS)
// ============================================================================
export function WitnessShotAnimationOverlay({
  state,
}: {
  state: ClientGameState;
}) {
  const shot = state.witnessShot;
  if (state.phase !== 'WITNESS_SHOT_ANIM' || !shot) return null;

  return (
    <div
      className={`fixed inset-0 z-[70] flex items-center justify-center p-6 overflow-hidden ${
        shot.success
          ? 'bg-[#120306] animate-screen-shake'
          : 'bg-[#060C18]'
      }`}
    >
      {/* Scene 1 FX: Shattered Glass Cracks & Crimson Blood Splatter SVG */}
      {shot.success ? (
        <svg
          viewBox="0 0 1200 800"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="bloodGlow" cx="50%" cy="48%" r="55%">
              <stop offset="0%" stopColor="rgba(220,38,38,0.68)" />
              <stop offset="45%" stopColor="rgba(127,29,29,0.42)" />
              <stop offset="100%" stopColor="rgba(18,3,6,0.95)" />
            </radialGradient>
          </defs>
          <rect width="1200" height="800" fill="url(#bloodGlow)" />
          {/* Blood splatter droplets */}
          <circle cx="600" cy="380" r="95" fill="rgba(185,28,28,0.45)" />
          <circle cx="485" cy="310" r="34" fill="rgba(153,27,27,0.55)" />
          <circle cx="720" cy="440" r="42" fill="rgba(185,28,28,0.5)" />
          <circle cx="655" cy="275" r="22" fill="rgba(220,38,38,0.6)" />
          <circle cx="520" cy="480" r="28" fill="rgba(153,27,27,0.52)" />
          <circle cx="790" cy="325" r="18" fill="rgba(220,38,38,0.48)" />
          {/* Shattered glass radial cracks */}
          <g stroke="rgba(254,226,226,0.55)" strokeWidth="2" fill="none">
            <path d="M600 380 L180 60" />
            <path d="M600 380 L1060 95" />
            <path d="M600 380 L1140 520" />
            <path d="M600 380 L860 760" />
            <path d="M600 380 L280 740" />
            <path d="M600 380 L70 420" />
            <path d="M600 380 L580 20" />
            <path
              d="M510 315 L590 250 L690 310 L710 430 L610 490 L495 435 Z"
              strokeWidth="1.5"
              opacity="0.7"
            />
          </g>
        </svg>
      ) : (
        <>
          {/* Scene 2 FX: Alternating Police Red-Blue Siren Wash */}
          <div className="absolute inset-0 pointer-events-none animate-siren-flash" />

          {/* Animated Courtroom Prison Bars Slamming Down */}
          <svg
            viewBox="0 0 1200 800"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none animate-prison-bars"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="steelBar" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#1E293B" />
                <stop offset="35%" stopColor="#64748B" />
                <stop offset="55%" stopColor="#94A3B8" />
                <stop offset="100%" stopColor="#0F172A" />
              </linearGradient>
            </defs>
            {/* Top & bottom steel frame beams */}
            <rect x="0" y="0" width="1200" height="36" fill="#0F172A" />
            <rect x="0" y="764" width="1200" height="36" fill="#0F172A" />
            {/* Horizontal reinforcement bar */}
            <rect
              x="0"
              y="140"
              width="1200"
              height="18"
              fill="#1E293B"
              opacity="0.88"
            />
            <rect
              x="0"
              y="642"
              width="1200"
              height="18"
              fill="#1E293B"
              opacity="0.88"
            />
            {/* Vertical prison bars across the viewport */}
            {[80, 210, 340, 470, 600, 730, 860, 990, 1120].map((x) => (
              <rect
                key={x}
                x={x - 10}
                y="0"
                width="20"
                height="800"
                fill="url(#steelBar)"
                opacity="0.78"
              />
            ))}
          </svg>
        </>
      )}

      {/* Center Sniper Lock / Courtroom Verdict Presentation */}
      <div className="relative z-10 max-w-2xl w-full text-center space-y-6">
        <div className="relative inline-flex flex-col items-center justify-center px-10 py-8 rounded-2xl border bg-black/82 shadow-2xl animate-sniper-lock border-white/25">
          {shot.success ? (
            <>
              <div className="flex items-center gap-2 text-xs font-mono-num font-bold tracking-[0.25em] text-rose-400 mb-2">
                <Crosshair className="w-4 h-4" />
                TARGET LOCKED · WITNESS ELIMINATED
              </div>
              <div className="font-display text-4xl sm:text-5xl font-bold text-white">
                {shot.targetName}
              </div>
              <div className="text-xs text-rose-300 mt-2">
                คือพยานตัวจริง — ถูกฆาตกร ({shot.murdererName}) สังหารปลิดชีพ!
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-xs font-mono-num font-bold tracking-[0.2em] text-sky-300 mb-2">
                <ShieldCheck className="w-5 h-5 text-sky-400" />
                {shot.timedOut
                  ? 'TIME EXPIRED · หมดเวลา 30 วินาที'
                  : 'INNOCENT · ไม่ใช่พยาน'}
              </div>
              <div className="font-display text-3xl sm:text-5xl font-bold text-white">
                {shot.timedOut ? shot.murdererName : shot.targetName}
              </div>
              <div className="text-xs text-sky-200 mt-2">
                {shot.timedOut
                  ? `ฆาตกร (${shot.murdererName}) ไม่ได้ลั่นไกภายใน 30 วินาที — ตำรวจเข้าจับกุมส่งฟ้องศาล!`
                  : `กระสุนพลาดเป้า! ${shot.targetName} ไม่ใช่พยาน — เจ้าหน้าที่ควบคุมตัว ${shot.murdererName} ขึ้นศาล!`}
              </div>
            </>
          )}
        </div>

        {/* Giant Dramatic Banner */}
        <div className="animate-verdict-stamp px-4 py-3 rounded-xl bg-black/75 border border-white/15">
          {shot.success ? (
            <h1 className="font-display text-3xl sm:text-5xl font-bold text-rose-400 leading-tight drop-shadow-lg">
              ฆาตกรสังหารพยานได้ถูกต้อง! ทีมฆาตกรพลิกกลับมาชนะ!
            </h1>
          ) : (
            <h1 className="font-display text-3xl sm:text-5xl font-bold text-amber-300 leading-tight drop-shadow-lg">
              ฆาตกรสังหารพยานผิดคน! ฆาตกรถูกจับขึ้นศาล!
            </h1>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 7. GAME OVER DOSSIER MODAL (WITH FULL REVEAL + POST-GAME AI BOT COMMENTS)
// ============================================================================
export function GameOverModal({
  state,
  onPlayAgain,
}: {
  state: ClientGameState;
  onPlayAgain: () => void;
}) {
  if (state.phase !== 'GAME_OVER' || !state.gameOver) return null;

  const summary = state.gameOver;
  const invWon = summary.winner === 'investigators';

  return (
    <div className="fixed inset-0 z-50 bg-black/84 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-xl bg-[#111724] border border-white/15 shadow-2xl overflow-hidden my-auto">
        <div
          className={`px-6 py-5 border-b ${
            invWon
              ? 'bg-sky-950/50 border-sky-500/30'
              : 'bg-rose-950/50 border-rose-500/30'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider mb-1">
            {invWon ? (
              <span className="text-sky-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                ปิดแฟ้มคดีสำเร็จ · ฝ่ายสืบสวนชนะ
              </span>
            ) : (
              <span className="text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                คดีปิดไม่ลง · ฝ่ายฆาตกรและผู้สมรู้ร่วมคิดชนะ
              </span>
            )}
          </div>
          <h2 className="font-display text-2xl font-bold text-white">
            {invWon
              ? 'ทีมสืบสวนคว้าชัยชนะ!'
              : 'ทีมฆาตกรเป็นฝ่ายชนะ!'}
          </h2>
          <p className="text-sm text-slate-200 mt-1.5">{summary.reason}</p>
        </div>

        <div className="p-6 space-y-5 max-h-[66vh] overflow-y-auto">
          {/* Truth Solution Box */}
          <div className="p-4 rounded-lg bg-[#0B0F18] border border-amber-500/30 space-y-3">
            <div className="text-xs font-semibold text-amber-400">
              เฉลยความลับทั้งหมดของคดีนี้
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[#141A29] border border-white/10">
                <div className="text-[11px] text-slate-400">ฆาตกรตัวจริง</div>
                <div className="text-sm font-bold text-rose-300 mt-0.5">
                  {summary.murdererName}
                </div>
                {summary.accompliceNames &&
                  summary.accompliceNames.length > 0 && (
                    <div className="text-[11px] text-rose-200/80 mt-1">
                      ผู้สมรู้ร่วมคิด: {summary.accompliceNames.join(', ')}
                    </div>
                  )}
              </div>

              <div className="p-3 rounded-lg bg-[#141A29] border border-white/10">
                <div className="text-[11px] text-slate-400">พยานตัวจริง</div>
                <div className="text-sm font-bold text-amber-300 mt-0.5">
                  {summary.witnessName ?? 'ไม่มีพยาน (โหมด 5 คน)'}
                </div>
                {summary.witnessHuntTargetName && (
                  <div className="text-[11px] text-slate-300 mt-1">
                    เป้าหมายที่ฆาตกรยิง: {summary.witnessHuntTargetName} (
                    {summary.witnessHuntSuccess ? 'ยิงถูก!' : 'ยิงพลาด'})
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg bg-[#0C1526] border border-sky-500/30">
                <div className="text-[11px] text-sky-300">อาวุธที่ใช้ก่อเหตุ</div>
                <div className="text-sm font-bold text-white mt-0.5 flex items-center gap-1.5">
                  <MeansIconSvg category={summary.solutionMeans.category} />
                  {summary.solutionMeans.name}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-[#220D14] border border-rose-500/30">
                <div className="text-[11px] text-rose-300">หลักฐานที่ทิ้งไว้</div>
                <div className="text-sm font-bold text-white mt-0.5 flex items-center gap-1.5">
                  <EvidenceIconSvg
                    category={summary.solutionEvidence.category}
                  />
                  {summary.solutionEvidence.name}
                </div>
              </div>
            </div>
          </div>

          {/* Post-Game AI Bot Reactions (All Bots Debrief After Role Reveal) */}
          {(summary.postGameReactionsStatus === 'loading' ||
            (summary.postGameReactions &&
              summary.postGameReactions.length > 0)) && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                  <MessageSquareQuote className="w-4 h-4" />
                  ความในใจและเสียงบ่นหลังรู้บทบาททุกคน (AI Debrief)
                </div>
                {summary.postGameReactions.length > 0 && (
                  <span className="text-[11px] font-mono-num text-slate-400">
                    {summary.postGameReactions.length} ความเห็น
                  </span>
                )}
              </div>

              {summary.postGameReactionsStatus === 'loading' &&
              summary.postGameReactions.length === 0 ? (
                <div className="p-3.5 rounded-lg bg-[#151C2B] border border-sky-500/20 text-xs text-slate-300">
                  บอท AI กำลังอ่านเฉลยบทบาทของทุกคนและพิมพ์ความในใจหลังจบเกม...
                </div>
              ) : (
                <div className="space-y-2">
                  {summary.postGameReactions.map((rx) => (
                    <div
                      key={rx.token}
                      className="p-3.5 rounded-lg bg-[#151C2B] border border-white/10 flex items-start gap-3"
                    >
                      <div className="shrink-0 mt-0.5">
                        <RoleArtBadge role={rx.role} size="sm" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-bold text-amber-300">
                            {rx.nickname}
                          </span>
                          <span className="text-sky-300/90 font-medium">
                            {ROLE_METADATA[rx.role].nameTh}
                          </span>
                          {rx.personalityLabel && (
                            <span className="text-slate-500 text-[11px]">
                              · {rx.personalityLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">
                          “{rx.text}”
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Full Role Reveal */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-300">
              เปิดเผยบทบาทของผู้เล่นทุกคน
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {summary.roleReveal.map((r) => {
                const meta = ROLE_METADATA[r.role];
                return (
                  <div
                    key={r.token}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#161D2C] border border-white/8"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <RoleArtBadge role={r.role} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {r.nickname}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {r.isBot
                            ? `AI · ${r.personalityLabel ?? ''}`
                            : 'ผู้เล่นจริง'}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        meta.team === 'murderer'
                          ? 'text-rose-400'
                          : r.role === 'witness'
                            ? 'text-amber-300'
                            : 'text-sky-300'
                      }`}
                    >
                      {meta.nameTh}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-white/10 bg-[#0D121D] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            ห้องเดิม{' '}
            <span className="font-mono-num text-amber-300">{state.roomId}</span>{' '}
            — เพื่อนที่หลุดไปสามารถกลับเข้าห้องเดิมได้ทันที
          </div>
          <button
            type="button"
            onClick={onPlayAgain}
            className="min-h-[48px] px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            เล่นใหม่อีกครั้ง (Play Again)
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 8. SECRET ROLE PRIVACY POP-UP (TAP TO PEEK / HIDE ON MOBILE & DESKTOP)
// ============================================================================
export function SecretRoleModal({
  open,
  state,
  onClose,
}: {
  open: boolean;
  state: ClientGameState;
  onClose: () => void;
}) {
  if (!open || !state.secret.myRole) return null;

  const myRole = state.secret.myRole;
  const meta = ROLE_METADATA[myRole];
  const murderer = state.players.find(
    (p) => p.token === state.secret.murdererToken
  );
  const truthMeans = murderer?.meansCards.find(
    (c) => c.id === state.secret.solution?.meansId
  );
  const truthEvidence = murderer?.evidenceCards.find(
    (c) => c.id === state.secret.solution?.evidenceId
  );
  const self = state.players.find((p) => p.token === state.selfToken);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/84 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-xl bg-[#121824] border-t sm:border border-amber-500/40 shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <RoleArtBadge role={myRole} size="md" />
            <div>
              <div className="text-xs text-amber-400 font-semibold">
                บทบาทลับของคุณ (ระวังคนข้างๆ แอบมอง!)
              </div>
              <h2 className="font-display text-xl font-bold text-white mt-0.5">
                {meta.nameTh}
              </h2>
              <div
                className={`text-xs font-semibold mt-0.5 ${
                  meta.team === 'murderer'
                    ? 'text-rose-400'
                    : myRole === 'witness'
                      ? 'text-amber-300'
                      : 'text-sky-300'
                }`}
              >
                {meta.team === 'murderer' ? 'ฝ่ายฆาตกร' : 'ฝ่ายสืบสวน'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          {meta.objective}
        </p>

        {(myRole === 'forensic' ||
          myRole === 'murderer' ||
          myRole === 'accomplice') &&
          state.secret.murdererName && (
            <div className="p-4 rounded-xl bg-[#0B101B] border border-amber-500/35 space-y-2.5">
              <div className="text-xs font-bold text-amber-300">
                ความลับของคดี (เห็นเฉพาะนิติเวช + ฆาตกร + ผู้สมรู้ร่วมคิด)
              </div>
              <div className="text-sm text-white">
                ฆาตกรตัวจริง:{' '}
                <strong className="text-rose-300">
                  {state.secret.murdererName}
                </strong>
              </div>
              {state.secret.accompliceNames &&
                state.secret.accompliceNames.length > 0 && (
                  <div className="text-sm text-slate-200">
                    ผู้สมรู้ร่วมคิด:{' '}
                    <strong className="text-rose-200">
                      {state.secret.accompliceNames.join(', ')}
                    </strong>
                  </div>
                )}
              {truthMeans && truthEvidence && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="p-2.5 rounded-lg bg-[#0D1A2E] border border-sky-500/40">
                    <div className="text-[11px] text-sky-300">อาวุธจริง</div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {truthMeans.name}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#260F17] border border-rose-500/40">
                    <div className="text-[11px] text-rose-300">หลักฐานจริง</div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      {truthEvidence.name}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

        {myRole === 'witness' && (
          <div className="p-4 rounded-xl bg-amber-950/35 border border-amber-500/40 space-y-1.5">
            <div className="text-xs font-bold text-amber-300">
              ผู้ต้องสงสัย 2 คนที่คุณเห็นในคืนเกิดเหตุ
            </div>
            <div className="text-base font-bold text-white">
              {(state.secret.witnessSuspectNames ?? []).join(' และ ')}
            </div>
            <p className="text-xs text-amber-100/85">
              ห้ามเปิดเผยตัวว่าคุณคือพยานเด็ดขาด หากฆาตกรรู้ตัวและสังหารคุณถูก ฝ่ายฆาตกรจะพลิกกลับมาชนะ!
            </p>
          </div>
        )}

        {self && myRole !== 'forensic' && (
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[#0C121D] border border-white/10">
            <span className="text-xs text-slate-300">สถานะตราตำรวจของคุณ</span>
            <span className="flex items-center gap-2 text-xs font-bold">
              <PoliceBadgeSvg active={self.hasBadge} size={20} />
              <span className={self.hasBadge ? 'text-amber-300' : 'text-slate-500'}>
                {self.hasBadge ? 'พร้อมใช้ (เหลือ 1 สิทธิ์)' : 'ใช้ไปแล้ว'}
              </span>
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[50px] py-3 rounded-xl bg-white/10 hover:bg-white/16 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
        >
          <EyeOff className="w-4 h-4" />
          ซ่อนบทบาททันที
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// 9. FULL-SCREEN CARD ZOOM & MARK MODAL (TAP ZOOM / LONG-PRESS ON MOBILE)
// ============================================================================
export function CardZoomModal({
  item,
  mark,
  onSetMark,
  onClose,
}: {
  item: {
    ownerName: string;
    kind: 'means' | 'evidence';
    card: MeansCard | EvidenceCard;
    isSolution: boolean;
  } | null;
  mark: 'none' | 'suspect' | 'ruled_out';
  onSetMark: (next: 'none' | 'suspect' | 'ruled_out') => void;
  onClose: () => void;
}) {
  if (!item) return null;

  const isMeans = item.kind === 'means';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/84 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className={`w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl border-t sm:border shadow-2xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5 animate-sheet-up ${
          isMeans
            ? 'bg-[#0D192E] border-sky-400/50'
            : 'bg-[#260E16] border-rose-400/50'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div
              className={`text-xs font-semibold ${
                isMeans ? 'text-sky-300' : 'text-rose-300'
              }`}
            >
              {isMeans
                ? 'การ์ดเครื่องมือสังหาร (Means)'
                : 'การ์ดหลักฐานสำคัญ (Evidence)'}
            </div>
            <div className="text-xs text-slate-300 mt-0.5">
              เจ้าของการ์ด: <strong>{item.ownerName}</strong>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-300 hover:bg-white/10"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          className={`p-6 rounded-xl border text-center space-y-3 ${
            item.isSolution
              ? 'bg-black/40 border-amber-400 ring-1 ring-amber-400/60'
              : isMeans
                ? 'bg-[#081224] border-sky-400/35'
                : 'bg-[#19080E] border-rose-400/35'
          }`}
        >
          <div className="flex justify-center scale-150 py-2">
            {isMeans ? (
              <MeansIconSvg
                category={(item.card as MeansCard).category}
              />
            ) : (
              <EvidenceIconSvg
                category={(item.card as EvidenceCard).category}
              />
            )}
          </div>
          <h3
            className={`font-display text-2xl font-bold text-white ${
              mark === 'ruled_out' ? 'line-through opacity-60' : ''
            }`}
          >
            {item.card.name}
          </h3>
          {item.isSolution && (
            <div className="text-xs font-bold text-amber-300">
              ★ ไพ่คำตอบจริงของคดีนี้
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="text-xs text-slate-300 text-center">
            ปักหมุดช่วยจำบนหน้าจอของคุณเอง (คนอื่นไม่เห็น)
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                onSetMark('suspect');
                onClose();
              }}
              className={`min-h-[48px] px-2 py-2.5 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
                mark === 'suspect'
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-black/40 border-white/15 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              <Star className="w-4 h-4" />
              น่าสงสัย
            </button>
            <button
              type="button"
              onClick={() => {
                onSetMark('ruled_out');
                onClose();
              }}
              className={`min-h-[48px] px-2 py-2.5 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
                mark === 'ruled_out'
                  ? 'bg-slate-200 text-slate-950 border-white'
                  : 'bg-black/40 border-white/15 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Ban className="w-4 h-4" />
              ตัดช้อยส์
            </button>
            <button
              type="button"
              onClick={() => {
                onSetMark('none');
                onClose();
              }}
              className="min-h-[48px] px-2 py-2.5 rounded-xl border bg-black/40 border-white/15 text-xs font-semibold text-slate-300 hover:bg-white/10 flex flex-col items-center justify-center gap-1"
            >
              <X className="w-4 h-4" />
              ล้างหมุด
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
