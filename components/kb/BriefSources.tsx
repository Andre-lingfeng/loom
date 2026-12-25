import type { Source } from "@/lib/kb/types";
import { card } from "./theme";

const formats = [
  ["file", "文档", "bg-violet-400"],
  ["text", "文字", "bg-sky-400"],
  ["url", "链接", "bg-teal-400"],
  ["image", "图片", "bg-orange-300"],
] as const;

// Reflect the actual local library, including a meaningful zero state.
export function BriefSources({ sources }: { sources: Source[] }) {
  const total = sources.length;
  const rows = formats.map(([kind, name, color]) => ({
    name,
    color,
    count: sources.filter((item) => item.kind === kind).length,
  }));
  return (
    <aside aria-label="本机素材构成" className={card + " hidden w-48 shrink-0 p-5 lg:block"}>
      <h3 className="text-xs text-white/70">本机可用素材</h3>
      <div className="my-3 text-3xl font-semibold tabular-nums">
        {total}
        <small className="ml-2 text-xs font-normal text-white/65">份</small>
      </div>
      <div className="mb-4 flex h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
        {total > 0 &&
          rows.map(({ name, color, count }) => (
            <span key={name} className={color} style={{ width: (100 * count) / total + "%" }} />
          ))}
      </div>
      <dl className="grid gap-3 text-xs text-white/75">
        {rows.map(({ name, count, color }) => (
          <div className="flex items-center justify-between" key={name}>
            <dt className="flex items-center gap-2">
              <span className={"h-1.5 w-1.5 rounded-full " + color} />
              {name}
            </dt>
            <dd className="tabular-nums text-white/90">{count}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 border-t border-white/10 pt-3 text-2xs leading-relaxed text-white/55">
        含示例，不计已归档的素材。
      </p>
    </aside>
  );
}
