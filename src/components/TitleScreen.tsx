import React, { useState } from 'react';
import {
  BookOpen,
  Volume2,
  VolumeX,
  ArrowRight,
  Users,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { TITLE_BACKDROP_SRC, TitleLockupSvg } from './SvgAssets.tsx';

interface SavedSession {
  playerToken: string;
  nickname: string;
  roomId: string;
}

interface TitleScreenProps {
  initialNickname: string;
  initialRoomCode: string;
  savedSession: SavedSession | null;
  connecting: boolean;
  errorMsg: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onOpenRules: () => void;
  onCreateRoom: (nickname: string, quickSoloBots?: number) => void;
  onJoinRoom: (roomId: string, nickname: string) => void;
  onReconnectSaved: () => void;
  onDismissSaved: () => void;
}

export function TitleScreen({
  initialNickname,
  initialRoomCode,
  savedSession,
  connecting,
  errorMsg,
  muted,
  onToggleMute,
  onOpenRules,
  onCreateRoom,
  onJoinRoom,
  onReconnectSaved,
  onDismissSaved,
}: TitleScreenProps) {
  const [nickname, setNickname] = useState(initialNickname);
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [mode, setMode] = useState<'create' | 'join'>(
    initialRoomCode ? 'join' : 'create'
  );
  const [backdropFailed, setBackdropFailed] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nickname.trim() || connecting) return;
    if (mode === 'create') {
      onCreateRoom(nickname.trim());
    } else {
      if (!roomCode.trim()) return;
      onJoinRoom(roomCode.trim().toUpperCase(), nickname.trim());
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#0B0E14] flex flex-col">
      {/* Full-bleed Noir Detective Desk Backdrop */}
      {!backdropFailed ? (
        <img
          src={TITLE_BACKDROP_SRC}
          alt="โต๊ะสืบสวนนิติวิทยาศาสตร์ยามค่ำคืน"
          referrerPolicy="no-referrer"
          onError={() => setBackdropFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-right opacity-75 pointer-events-none select-none"
        />
      ) : (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 75% 35%, rgba(217,119,6,0.18), rgba(15,23,42,0.92) 55%, #0B0E14 100%)',
          }}
        />
      )}

      {/* Measured Scrim ensuring >= 4.5:1 text contrast on left negative space */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#090C12] via-[#090C12]/88 to-[#090C12]/35 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#090C12] via-transparent to-[#090C12]/50 pointer-events-none" />

      {/* Minimal Game Shell Top Controls */}
      <div className="relative z-10 flex items-center justify-between px-6 sm:px-10 py-5">
        <div className="text-xs text-slate-400 flex items-center gap-2">
          <span>Deception: Murder in Hong Kong</span>
          <span aria-hidden="true">·</span>
          <span>5–12 ผู้เล่น</span>
          <span aria-hidden="true">·</span>
          <span>AI 8 บุคลิกภาษาไทย</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenRules}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-4 h-4 text-amber-400" />
            กติกาและ Deploy
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 transition-colors"
            aria-label={muted ? 'เปิดเสียงเอฟเฟกต์' : 'ปิดเสียงเอฟเฟกต์'}
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-sky-300" />
            )}
          </button>
        </div>
      </div>

      {/* Main Left-Aligned Hero Dossier Console */}
      <div className="relative z-10 flex-1 flex items-center px-6 sm:px-10 lg:px-16 pb-10">
        <div className="w-full max-w-[460px] space-y-6">
          <div className="space-y-3">
            <TitleLockupSvg />
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-[42ch]">
              อ่านใจฆาตกรที่แฝงตัวอยู่ในทีมสืบสวน ถอดรหัสกระสุนไม้จากนักนิติวิทยาศาสตร์ และใช้ตราตำรวจปิดคดีก่อนหมด 3 รอบ
            </p>
          </div>

          {/* Saved Session Auto-Reconnect Card */}
          {savedSession && (
            <div className="p-4 rounded-xl bg-amber-950/35 border border-amber-500/35 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-amber-300 font-medium">
                    พบแฟ้มคดีค้างอยู่จากเซสชันล่าสุด
                  </div>
                  <div className="text-sm text-white font-semibold mt-0.5">
                    ห้อง{' '}
                    <span className="font-mono-num text-amber-300">
                      {savedSession.roomId}
                    </span>{' '}
                    · ชื่อ {savedSession.nickname}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDismissSaved}
                  className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1"
                >
                  ข้าม
                </button>
              </div>
              <button
                type="button"
                disabled={connecting}
                onClick={onReconnectSaved}
                className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <RotateCcw className="w-4 h-4" />
                กลับเข้าควบคุมห้องเดิมทันที
              </button>
            </div>
          )}

          {/* Create / Join Dossier Form */}
          <form
            onSubmit={handleSubmit}
            className="p-5 sm:p-6 rounded-xl bg-[#121722]/92 border border-white/12 shadow-2xl space-y-4"
          >
            {/* Segmented Mode Control */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0A0E16] border border-white/8">
              <button
                type="button"
                onClick={() => setMode('create')}
                className={`py-2 px-3 rounded-md text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  mode === 'create'
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                สร้างห้องใหม่
              </button>
              <button
                type="button"
                onClick={() => setMode('join')}
                className={`py-2 px-3 rounded-md text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  mode === 'join'
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                เข้าร่วมด้วยรหัสห้อง
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="nickname-input"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  ชื่อเล่นนักสืบของคุณ
                </label>
                <input
                  id="nickname-input"
                  type="text"
                  maxLength={18}
                  required
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="เช่น หมวดเจมส์, มายด์, สารวัตรต้น..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0F18] border border-white/15 text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-sky-400 transition-colors"
                />
              </div>

              {mode === 'join' && (
                <div>
                  <label
                    htmlFor="room-code-input"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    รหัสห้อง 6 ตัวอักษร
                  </label>
                  <input
                    id="room-code-input"
                    type="text"
                    maxLength={8}
                    required
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                    placeholder="เช่น A4K9P2"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0F18] border border-white/15 text-amber-300 font-mono-num tracking-widest uppercase placeholder:text-slate-500 placeholder:tracking-normal text-sm focus:outline-none focus:border-amber-400 transition-colors"
                  />
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={
                connecting ||
                !nickname.trim() ||
                (mode === 'join' && !roomCode.trim())
              }
              className="w-full py-3 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-45 whitespace-nowrap"
            >
              {connecting ? (
                'กำลังเชื่อมต่อเซิร์ฟเวอร์...'
              ) : mode === 'create' ? (
                <>
                  เปิดแฟ้มคดีใหม่
                  <ArrowRight className="w-4 h-4" />
                </>
              ) : (
                <>
                  เข้าสู่ห้องสืบสวน
                  <Users className="w-4 h-4" />
                </>
              )}
            </button>

            {mode === 'create' && (
              <button
                type="button"
                disabled={connecting || !nickname.trim()}
                onClick={() => onCreateRoom(nickname.trim(), 6)}
                className="w-full py-2.5 px-4 rounded-lg bg-slate-800/90 hover:bg-slate-700/90 text-slate-100 border border-white/10 font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-45 whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-sky-400" />
                สร้างห้องพร้อมบอท AI 5 ตัว (โหมด 6 คนทันที)
              </button>
            )}
          </form>

          {/* Single flat control-hint line */}
          <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>คลิกไพ่เพื่อโน้ตเบาะแส</span>
            <span aria-hidden="true">·</span>
            <span>ใช้ตราตำรวจเพื่อปิดคดี</span>
            <span aria-hidden="true">·</span>
            <span>Enter ส่งข้อความแชท</span>
          </div>
        </div>
      </div>
    </div>
  );
}
