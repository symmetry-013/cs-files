import React, { useState, useRef, useEffect } from 'react';
import {
  Copy,
  Check,
  UserPlus,
  Users,
  Play,
  LogOut,
  Trash2,
  BookOpen,
  Volume2,
  VolumeX,
  Send,
  Crown,
  Bot,
  SlidersHorizontal,
  Clock,
  Microscope,
} from 'lucide-react';
import type {
  AnalysisTimeOption,
  ClientGameState,
  ForensicMode,
  RoomSettings,
} from '../shared/types.ts';
import { TABLE_MAT_SRC } from './SvgAssets.tsx';

interface LobbyViewProps {
  state: ClientGameState;
  muted: boolean;
  errorMsg: string | null;
  onToggleMute: () => void;
  onOpenRules: () => void;
  onLeaveRoom: () => void;
  onAddBot: () => void;
  onFillBots: (count: number) => void;
  onKickPlayer: (targetToken: string) => void;
  onUpdateSettings: (patch: Partial<RoomSettings>) => void;
  onStartGame: () => void;
  onSendChat: (text: string) => void;
}

export function LobbyView({
  state,
  muted,
  errorMsg,
  onToggleMute,
  onOpenRules,
  onLeaveRoom,
  onAddBot,
  onFillBots,
  onKickPlayer,
  onUpdateSettings,
  onStartGame,
  onSendChat,
}: LobbyViewProps) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [chatInput, setChatInput] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const self = state.players.find((p) => p.token === state.selfToken);
  const isHost = Boolean(self?.isHost);
  const playerCount = state.players.length;
  const canStart = playerCount >= 5 && playerCount <= 12;
  const selectedForensicValue =
    state.settings.selectedForensicToken &&
    state.settings.selectedForensicToken !== 'RANDOM' &&
    state.players.some((p) => p.token === state.settings.selectedForensicToken)
      ? state.settings.selectedForensicToken
      : 'RANDOM';
  const selectedForensicPlayer =
    selectedForensicValue !== 'RANDOM'
      ? state.players.find((p) => p.token === selectedForensicValue)
      : null;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state.chat.length]);

  const copyRoomCode = () => {
    void navigator.clipboard?.writeText(state.roomId);
    setCopied('code');
    setTimeout(() => setCopied(null), 1800);
  };

  const copyInviteLink = () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${state.roomId}`;
    void navigator.clipboard?.writeText(url);
    setCopied('link');
    setTimeout(() => setCopied(null), 1800);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatInput);
    setChatInput('');
  };

  // Compute role breakdown preview for current player count
  const getRolePreview = (n: number) => {
    if (n < 5) return 'ต้องการอย่างน้อย 5 ผู้เล่น (เพิ่มบอท AI หรือชวนเพื่อน)';
    if (n === 5) return 'นิติวิทยาศาสตร์ 1 · ฆาตกร 1 · ผู้สืบสวน 3';
    const accomplices =
      n >= 10 && state.settings.doubleAccompliceAtTen ? 2 : 1;
    const investigators = n - 3 - accomplices;
    return `นิติวิทยาศาสตร์ 1 · ฆาตกร 1 · ผู้สมรู้ร่วมคิด ${accomplices} · พยาน 1 · ผู้สืบสวน ${investigators}`;
  };

  const forensicModes: Array<{ value: ForensicMode; label: string }> = [
    { value: 'random', label: 'สุ่ม (คน + AI)' },
    { value: 'human_only', label: 'คนเท่านั้น' },
    { value: 'ai_only', label: 'AI เท่านั้น' },
  ];

  const analysisTimeOptions: Array<{
    value: AnalysisTimeOption;
    label: string;
  }> = [
    { value: 30, label: '30 วินาที' },
    { value: 45, label: '45 วินาที' },
    { value: 60, label: '1 นาที' },
    { value: 90, label: '1 นาที 30 วิ' },
    { value: 120, label: '2 นาที' },
  ];

  return (
    <div className="relative min-h-screen bg-[#0B0E14] text-slate-100 flex flex-col">
      {/* Subtle table mat texture */}
      <img
        src={TABLE_MAT_SRC}
        alt=""
        referrerPolicy="no-referrer"
        className="fixed inset-0 w-full h-full object-cover opacity-20 pointer-events-none select-none"
      />

      {/* Compact Top Bar */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-5 sm:px-8 py-3.5 border-b border-white/10 bg-[#0D111A]/90">
        <div className="flex items-center gap-4">
          <span className="font-display text-lg font-bold tracking-wider text-white whitespace-nowrap">
            CS FILES
          </span>
          <span className="text-slate-600" aria-hidden="true">
            /
          </span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">รหัสห้อง</span>
            <button
              type="button"
              onClick={copyRoomCode}
              className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 font-mono-num text-sm font-semibold tracking-wider hover:bg-amber-500/25 flex items-center gap-1.5 transition-colors"
            >
              {state.roomId}
              {copied === 'code' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 whitespace-nowrap transition-colors"
            >
              {copied === 'link' ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์เชิญ'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenRules}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-1.5 whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-400" />
            กติกา
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10"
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
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-300 bg-rose-950/40 hover:bg-rose-950/70 border border-rose-500/30 flex items-center gap-1.5 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            ออกจากห้อง
          </button>
        </div>
      </header>

      {/* Main 12-col Lobby Workspace */}
      <main className="relative z-10 flex-1 max-w-[1400px] w-full mx-auto p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 8 cols: Roster + Host Controls */}
        <div className="lg:col-span-8 space-y-6">
          {/* Player Roster Panel */}
          <section className="rounded-xl bg-[#121824]/92 border border-white/10 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
              <div>
                <h1 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-sky-400" />
                  รายชื่อทีมสืบสวน ({playerCount}/12)
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  {getRolePreview(playerCount)}
                </p>
              </div>

              {isHost && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={playerCount >= 12}
                    onClick={onAddBot}
                    className="px-3 py-2 rounded-lg text-xs font-semibold bg-sky-600/20 hover:bg-sky-600/35 text-sky-200 border border-sky-500/35 flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    เพิ่มบอท AI +1
                  </button>
                  {playerCount < 6 && (
                    <button
                      type="button"
                      onClick={() => onFillBots(6)}
                      className="px-3 py-2 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 transition-colors whitespace-nowrap"
                    >
                      เติมให้ครบ 6 คน
                    </button>
                  )}
                  {playerCount < 8 && (
                    <button
                      type="button"
                      onClick={() => onFillBots(8)}
                      className="px-3 py-2 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 transition-colors whitespace-nowrap"
                    >
                      เติมให้ครบ 8 คน
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-white/8">
              {state.players.map((p, idx) => (
                <div
                  key={p.token}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 bg-[#121824]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center font-mono-num text-xs font-bold shrink-0 border ${
                        p.isBot
                          ? 'bg-slate-800/80 border-sky-500/30 text-sky-300'
                          : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                      }`}
                    >
                      {p.isBot ? <Bot className="w-4 h-4" /> : idx + 1}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-white truncate">
                          {p.nickname}
                        </span>
                        {p.token === state.selfToken && (
                          <span className="text-xs text-amber-400 shrink-0">
                            (คุณ)
                          </span>
                        )}
                        {p.isHost && (
                          <Crown
                            className="w-3.5 h-3.5 text-amber-400 shrink-0"
                            aria-label="หัวหน้าห้อง"
                          />
                        )}
                        {selectedForensicValue === p.token && (
                          <span className="text-[11px] font-semibold text-sky-300 shrink-0">
                            · นิติเวช
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">
                        {p.isBot ? (
                          <span>
                            AI · {p.personalityLabel ?? 'บอทสืบสวน'}
                          </span>
                        ) : p.connected ? (
                          <span className="text-emerald-400">
                            ผู้เล่นออนไลน์
                          </span>
                        ) : (
                          <span className="text-rose-400">
                            กำลังเชื่อมต่อใหม่...
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isHost && p.token !== state.selfToken && (
                    <button
                      type="button"
                      onClick={() => onKickPlayer(p.token)}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors shrink-0"
                      title={`นำ ${p.nickname} ออกจากห้อง`}
                      aria-label={`เตะ ${p.nickname}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Host Configuration & Start Game Panel */}
          <section className="rounded-xl bg-[#121824]/92 border border-white/10 p-5 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-amber-400" />
                ตั้งค่าคดี {isHost ? '' : '(ดูอย่างเดียว — หัวหน้าห้องตั้งค่า)'}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Analysis Time per Player (Host Configurable) */}
              <div className="md:col-span-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    เวลาวิเคราะห์ต่อคน (Analysis Time)
                  </div>
                  <span className="text-[11px] font-mono-num text-amber-300">
                    ค่าปัจจุบัน: {state.settings.analysisTimeSec ?? 60} วินาที/คิว
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 rounded-lg bg-[#0B0F18] border border-white/10">
                  {analysisTimeOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        onUpdateSettings({ analysisTimeSec: opt.value })
                      }
                      className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap font-mono-num ${
                        (state.settings.analysisTimeSec ?? 60) === opt.value
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:text-white hover:bg-white/5 disabled:hover:bg-transparent disabled:hover:text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Host Dynamic Forensic Scientist Selector (Random or Specific Player/Bot) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="forensic-select"
                    className="text-xs font-semibold text-sky-200 flex items-center gap-1.5"
                  >
                    <Microscope className="w-3.5 h-3.5 text-sky-400" />
                    ผู้รับบทนิติเวช (Forensic Scientist)
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {selectedForensicPlayer ? 'ล็อกตัวบุคคล' : 'สุ่มอัตโนมัติ'}
                  </span>
                </div>

                {isHost ? (
                  <select
                    id="forensic-select"
                    value={selectedForensicValue}
                    onChange={(e) =>
                      onUpdateSettings({
                        selectedForensicToken: e.target.value,
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0F18] border border-sky-500/40 text-sm text-white focus:outline-none focus:border-sky-400"
                  >
                    <option value="RANDOM">สุ่มอัตโนมัติ (Random)</option>
                    {state.players.map((p) => {
                      const roleTag = p.isBot
                        ? 'บอท AI'
                        : p.token === state.selfToken
                          ? 'ฉัน · หัวหน้าห้อง'
                          : 'ผู้เล่น';
                      return (
                        <option key={p.token} value={p.token}>
                          {p.nickname} ({roleTag})
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <div className="min-h-[42px] px-3 py-2 rounded-lg bg-[#0B0F18] border border-white/10 text-sm text-sky-200 flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      {selectedForensicPlayer
                        ? `${selectedForensicPlayer.nickname} (${
                            selectedForensicPlayer.isBot
                              ? 'บอท AI'
                              : selectedForensicPlayer.token === state.selfToken
                                ? 'คุณ'
                                : 'ผู้เล่น'
                          })`
                        : 'สุ่มอัตโนมัติ (Random)'}
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      หัวหน้าห้องตั้งค่า
                    </span>
                  </div>
                )}

                {selectedForensicValue === 'RANDOM' && (
                  <div className="space-y-1">
                    <div className="text-[11px] text-slate-400">
                      ขอบเขตการสุ่มอัตโนมัติ
                    </div>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B0F18] border border-white/10">
                      {forensicModes.map((m) => (
                        <button
                          key={m.value}
                          type="button"
                          disabled={!isHost}
                          onClick={() =>
                            onUpdateSettings({ forensicMode: m.value })
                          }
                          className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            state.settings.forensicMode === m.value
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-400 hover:text-slate-200 disabled:hover:text-slate-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Extra Toggles */}
              <div className="space-y-2.5">
                <label className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[#0B0F18] border border-white/10 cursor-pointer">
                  <span className="text-xs text-slate-200">
                    เปิดใช้งานไทล์อีเว้นพิเศษ (รอบ 2 และ 3)
                  </span>
                  <input
                    type="checkbox"
                    disabled={!isHost}
                    checked={state.settings.useEventTiles}
                    onChange={(e) =>
                      onUpdateSettings({ useEventTiles: e.target.checked })
                    }
                    className="w-4 h-4 accent-amber-500"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[#0B0F18] border border-white/10 cursor-pointer">
                  <span className="text-xs text-slate-200">
                    เพิ่มผู้สมรู้ร่วมคิดคนที่ 2 เมื่อครบ 10–12 คน
                  </span>
                  <input
                    type="checkbox"
                    disabled={!isHost}
                    checked={state.settings.doubleAccompliceAtTen}
                    onChange={(e) =>
                      onUpdateSettings({
                        doubleAccompliceAtTen: e.target.checked,
                      })
                    }
                    className="w-4 h-4 accent-amber-500"
                  />
                </label>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-white/10">
              <div className="text-xs text-slate-400">
                {canStart
                  ? 'พร้อมเริ่มเกม! บอท AI จะสุ่มชื่อไทยใหม่และรับบุคลิกไม่ซ้ำกันทุกเกม'
                  : `ต้องเพิ่มอีก ${5 - playerCount} คน (กดปุ่มเติมบอท AI ด้านบนได้เลย)`}
              </div>

              {isHost ? (
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={onStartGame}
                  className="px-6 py-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm flex items-center gap-2 transition-colors disabled:opacity-40 whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  เริ่มสืบสวนคดี ({playerCount} คน)
                </button>
              ) : (
                <div className="text-xs font-medium text-amber-300">
                  รอหัวหน้าห้องกดเริ่มเกม...
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right 4 cols: Lobby Chat */}
        <aside className="lg:col-span-4 rounded-xl bg-[#121824]/92 border border-white/10 flex flex-col h-[500px] lg:h-[600px] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-white">
              ห้องสนทนาก่อนเริ่มคดี
            </h2>
            <span className="text-xs text-slate-400 font-mono-num">
              {state.chat.length} ข้อความ
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-sm">
            {state.chat.map((m) => (
              <div key={m.id}>
                {m.kind === 'system' ? (
                  <div className="text-xs text-slate-400 py-1 border-b border-white/5">
                    {m.text}
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold text-sky-300">
                      {m.senderName}
                    </span>
                    <p className="text-sm text-slate-200 break-words">
                      {m.text}
                    </p>
                  </div>
                )}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={handleChatSubmit}
            className="p-3 border-t border-white/10 flex items-center gap-2 bg-[#0D121C]"
          >
            <input
              type="text"
              maxLength={240}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="พิมพ์คุยกับเพื่อนในห้อง..."
              className="flex-1 px-3 py-2 rounded-lg bg-[#090D14] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={!chatInput.trim()}
              className="w-10 h-10 rounded-lg bg-sky-600 hover:bg-sky-500 text-white flex items-center justify-center transition-colors disabled:opacity-40 shrink-0"
              aria-label="ส่งข้อความ"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      </main>
    </div>
  );
}
