import React, { useState } from 'react';
import { X, BookOpen, Shield, Server } from 'lucide-react';
import { ROLE_METADATA } from '../shared/gameData.ts';
import type { RoleType } from '../shared/types.ts';

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export function RulesModal({ open, onClose }: RulesModalProps) {
  const [tab, setTab] = useState<'rules' | 'roles' | 'deploy'>('rules');

  if (!open) return null;

  const rolesOrder: RoleType[] = [
    'forensic',
    'murderer',
    'accomplice',
    'witness',
    'investigator',
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-xl bg-[#121722] border border-white/15 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="font-display text-lg font-bold tracking-wide text-slate-100">
            คู่มือการสืบสวน · CS Files
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Interactive Tabs */}
        <div className="flex items-center gap-1 px-6 pt-3 pb-2 border-b border-white/10 bg-[#0E131D]">
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap flex items-center gap-2 transition-colors ${
              tab === 'rules'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            กติกาและขั้นตอนเกม
          </button>
          <button
            type="button"
            onClick={() => setTab('roles')}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap flex items-center gap-2 transition-colors ${
              tab === 'roles'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Shield className="w-4 h-4" />
            บทบาท (5–12 คน)
          </button>
          <button
            type="button"
            onClick={() => setTab('deploy')}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap flex items-center gap-2 transition-colors ${
              tab === 'deploy'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Server className="w-4 h-4" />
            Deploy บน Render.com
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm leading-relaxed text-slate-300">
          {tab === 'rules' && (
            <>
              <section className="space-y-2">
                <h3 className="font-display text-base font-bold text-amber-400">
                  1. อุปกรณ์ในกล่อง (ครบ 100%)
                </h3>
                <p>
                  การ์ดเครื่องมือสังหารสีน้ำเงิน <span className="font-mono-num text-sky-300">90</span> ใบ · การ์ดหลักฐานสำคัญสีแดง{' '}
                  <span className="font-mono-num text-rose-300">200</span> ใบ · ไทล์จุดเกิดเหตุและอีเว้น{' '}
                  <span className="font-mono-num text-amber-300">32</span> ใบ (สาเหตุการตาย 1, สถานที่ 1, จุดเกิดเหตุ 24, อีเว้นพิเศษ 6) · ตราตำรวจสูงสุด 11 ชิ้น · กระสุนไม้ 6 นัด
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="font-display text-base font-bold text-amber-400">
                  2. ลำดับการเล่นในแต่ละรอบ
                </h3>
                <ol className="space-y-2 list-decimal list-inside text-slate-300">
                  <li>
                    <strong className="text-white">คืนเกิดเหตุ (Night):</strong>{' '}
                    ฆาตกรเลือกไพ่เครื่องมือสีน้ำเงิน 1 ใบ และหลักฐานสีแดง 1 ใบจากไพ่ 4+4 บนมือ ผู้สมรู้ร่วมคิดจะเห็นฆาตกร ส่วนพยานจะเห็นกลุ่มผู้ต้องสงสัยโดยไม่รู้ไพ่คำตอบ
                  </li>
                  <li>
                    <strong className="text-white">รอบที่ 1 (วางเบาะแส 6 นัด):</strong>{' '}
                    นักนิติวิทยาศาสตร์วางกระสุนไม้ 6 นัดบนไทล์สาเหตุการตาย + สถานที่ + 4 ไทล์จุดเกิดเหตุ (นักนิติฯ ห้ามพิมพ์แชทตลอดเกม)
                  </li>
                  <li>
                    <strong className="text-white">อภิปราย 60 วินาที:</strong>{' '}
                    ผู้สืบสวนและบอท AI ช่วยกันวิเคราะห์ หากผู้เล่นที่เป็นคนจริงทุกคนกด "ยืนยัน / ข้ามเวลา" เกมจะไปรอบถัดไปทันที
                  </li>
                  <li>
                    <strong className="text-white">รอบที่ 2 และ 3:</strong>{' '}
                    นักนิติวิทยาศาสตร์เปลี่ยนไทล์จุดเกิดเหตุเดิม 1 ใบเป็นใบใหม่พร้อมวางกระสุนไม้ (และอาจมีไทล์อีเว้นพิเศษส่งผลต่อกติกาในรอบนั้น)
                  </li>
                  <li>
                    <strong className="text-white">การใช้ตราตำรวจไขคดี:</strong>{' '}
                    ผู้เล่นที่ไม่ใช่นักนิติฯ มีตราตำรวจคนละ 1 ชิ้น ใช้ระบุ [ชื่อคนร้าย + ไพ่สีน้ำเงิน + ไพ่สีแดง] หากทายถูกและมีพยานอยู่ในเกม ฆาตกรจะได้โอกาสสุดท้ายชี้ตัวพยานเพื่อพลิกกลับมาชนะ!
                  </li>
                </ol>
              </section>

              <section className="space-y-1.5 pt-2 border-t border-white/10 text-xs text-slate-400">
                <p>
                  ระบบป้องกันหลุด (AI Takeover): หากผู้เล่นหลุดระหว่างเกม บอท AI จะเข้าควบคุมแทนทันที และเมื่อผู้เล่นรีเฟรชหรือเข้าห้องเดิมด้วยชื่อ/เครื่องเดิม สิทธิ์การควบคุมและไพ่เดิมจะถูกคืนให้ทันที
                </p>
              </section>
            </>
          )}

          {tab === 'roles' && (
            <div className="space-y-4">
              <div className="text-xs text-slate-400">
                5 คน: นิติฯ 1 · ฆาตกร 1 · ผู้สืบสวน 3 / 6–9 คน: เพิ่มผู้สมรู้ร่วมคิด 1 และพยาน 1 / 10–12 คน: เพิ่มผู้สมรู้ร่วมคิดคนที่ 2 ได้
              </div>
              <div className="divide-y divide-white/10 border border-white/10 rounded-lg overflow-hidden">
                {rolesOrder.map((r) => {
                  const meta = ROLE_METADATA[r];
                  return (
                    <div key={r} className="p-4 bg-[#151B28]/80 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          {meta.nameTh}{' '}
                          <span className="text-xs font-normal text-slate-400">
                            · {meta.nameEn}
                          </span>
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            meta.team === 'murderer'
                              ? 'text-rose-400'
                              : 'text-sky-400'
                          }`}
                        >
                          {meta.team === 'murderer' ? 'ฝ่ายฆาตกร' : 'ฝ่ายสืบสวน'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300">{meta.objective}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'deploy' && (
            <div className="space-y-3 text-xs sm:text-sm">
              <p className="text-slate-300">
                โปรเจกต์นี้ถูกออกแบบเป็น Single Web Service (Express + Socket.io + Static Frontend) เพื่อให้ Deploy ขึ้น Render.com ได้ทันทีโดยไม่ต้องใช้ฐานข้อมูล:
              </p>
              <ol className="space-y-2 list-decimal list-inside text-slate-300">
                <li>Push โค้ดขึ้น GitHub Repository</li>
                <li>
                  เข้าไปที่ Render.com เลือก <strong>New → Web Service</strong> แล้วเชื่อมต่อ GitHub Repo
                </li>
                <li>
                  ตั้งค่า Build Command:{' '}
                  <code className="px-1.5 py-0.5 rounded bg-black/50 font-mono-num text-amber-300">
                    npm install && npm run build
                  </code>
                </li>
                <li>
                  ตั้งค่า Start Command:{' '}
                  <code className="px-1.5 py-0.5 rounded bg-black/50 font-mono-num text-amber-300">
                    npm start
                  </code>{' '}
                  (แนะนำ Node 22+ หรือใช้ <code className="font-mono-num text-sky-300">npx tsx server.ts</code>)
                </li>
                <li>
                  ไปที่แท็บ <strong>Environment</strong> และเพิ่มตัวแปร{' '}
                  <code className="font-mono-num text-emerald-300">GEMINI_API_KEY</code> และ/หรือ{' '}
                  <code className="font-mono-num text-emerald-300">GROQ_API_KEY</code> (ระบบสลับสำรองให้อัตโนมัติ)
                </li>
              </ol>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
