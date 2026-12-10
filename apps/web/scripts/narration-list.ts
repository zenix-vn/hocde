// Liệt kê mọi câu tiếng Việt mà web sẽ đọc, để tạo audio sẵn bằng VieNeu-TTS.
// Đầu vào (stdin): JSON mảng các bài học (đã chuyển từ content/**/*.yaml).
// Đầu ra (stdout): mỗi dòng một JSON {"id","text"}, không trùng lặp.
// Chạy: node --experimental-strip-types --no-warnings scripts/narration-list.ts < lessons.json
// Phải khớp với các chỗ gọi speak() trong src/components/lesson/*.tsx.
import { readFileSync } from "node:fs";
import { audioId, blockSegments, numberWord, optionSegment, type Lang, type Segment } from "../src/lib/narration.ts";
import { composeSyllable, TONE_MARKS } from "../src/lib/vietnamese.ts";

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const asLang = (v: unknown): Lang => (v === "en" ? "en" : "vi");

const out = new Map<string, string>();
function add(segs: Segment[]) {
  for (const s of segs) {
    const text = s.text.trim();
    if (s.lang !== "vi" || !text || !/\p{L}|\d/u.test(text)) continue;
    out.set(audioId(text, "vi"), text);
  }
}

// Câu cố định trong giao diện
add([
  { text: "Giỏi lắm! Đúng rồi.", lang: "vi" },
  { text: "Chưa đúng, bé thử lại nhé.", lang: "vi" },
  { text: "Xin chào bé yêu!", lang: "vi" },
]);
for (let n = 0; n <= 20; n++) add([{ text: numberWord(n, "vi"), lang: "vi" }]); // Counters

const lessons = JSON.parse(readFileSync(0, "utf8")) as Obj[];
for (const lesson of lessons) {
  for (const b of arr(lesson.blocks) as Obj[]) {
    if (b.type === "exercise") {
      const lang = asLang(b.lang);
      const optLang: Lang = b.option_lang === "en" ? "en" : b.option_lang === "vi" ? "vi" : lang;
      add(blockSegments({ ...b, type: "exercise" }));
      for (const o of arr(b.options) as Obj[]) add([optionSegment(str(o.text), o.lang ? asLang(o.lang) : optLang, str(o.say) || undefined)]);
      for (const l of arr(b.left)) add([optionSegment(str(l), optLang)]);
      for (const r of arr(b.right)) if (/\p{L}/u.test(str(r))) add([optionSegment(str(r), "vi")]);
      if (b.hint) add(blockSegments({ say: b.hint }));
      if (b.explanation) add(blockSegments({ say: b.explanation }));
      continue;
    }
    add(blockSegments(b));
    const cfg = (b.config ?? {}) as Obj;
    if (b.type === "interactive" && b.kind === "syllable_builder") {
      const tones = (arr(cfg.tones).length ? arr(cfg.tones).map(str) : Object.keys(TONE_MARKS)).filter((t) => t in TONE_MARKS);
      for (const t of tones) add([{ text: composeSyllable(str(cfg.onset), str(cfg.rhyme), t), lang: "vi" }]);
    }
    if (b.type === "interactive" && b.kind === "flashcards") {
      const lang: Lang = cfg.lang === "vi" ? "vi" : "en";
      for (const c of arr(cfg.cards) as Obj[]) add([{ text: str(c.word), lang }, { text: str(c.meaning), lang: "vi" }]);
    }
  }
}

for (const [id, text] of out) process.stdout.write(JSON.stringify({ id, text }) + "\n");
