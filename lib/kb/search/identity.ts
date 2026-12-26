import { normalize } from "../retrieval-terms.ts";
import { affinity, type Need, type Note } from "./alignment.ts";

// A number in a different clause may belong to a different assignee.
const identifier =
  /[a-z]+[-_.]?\d{1,12}|[\p{Script=Han}a-z]{1,8}[一二三四五六七八九十\d]+号|[“「《『"]([^“”「」《》『』"\n，。]{2,18})[”」》』"]/gu;
function labels(clause: string) {
  const ids = new Set<string>();
  for (const m of clause.matchAll(identifier)) {
    const key = m[1] ?? m[0];
    if (/^(?:今天|不明|未知|其他|没有|待定|未定|是的)$/u.test(key)) continue;
    ids.add(key);
    if (!m[1] && key.endsWith("号") && key.length > 3) {
      const suffix = key.match(/[^一二三四五六七八九十\d]{1,2}[一二三四五六七八九十\d]+号$/u)?.[0];
      if (suffix) {
        ids.add(suffix);
        const item = suffix.match(/([^一二三四五六七八九十\d])([一二三四五六七八九十\d]+号)$/u);
        // “三号箱” and “箱三号” are alternative word orders.
        if (item) ids.add(item[2] + item[1]);
      }
    }
  }
  return [...ids];
}

export function identifiers(quote: string, needs: Need[]) {
  const keys = needs.flatMap((n) => [...n.keys, ...n.context]);
  let best = -1;
  let selected: string[] = [];
  for (const clause of normalize(quote).split(/[,;。!?]/u)) {
    const ids = labels(clause);
    if (!ids.length) continue;
    const score = affinity(keys, clause);
    if (score > best) {
      best = score;
      selected = ids;
    } else if (score === best) selected = selected.filter((id) => ids.includes(id));
  }
  return selected;
}

function contains(text: string, id: string) {
  for (let start = text.indexOf(id); start !== -1; start = text.indexOf(id, start + 1)) {
    const left = text[start - 1] ?? "";
    const right = text[start + id.length] ?? "";
    if (/^[a-z0-9]/.test(id) && /[a-z0-9_-]/.test(left)) continue;
    if (/[a-z0-9]$/.test(id) && /[a-z0-9_-]/.test(right)) continue;
    if (/^[一二三四五六七八九十\d]/.test(id) && /[一二三四五六七八九十\d]/.test(left)) continue;
    if (id.length <= 2 && /^\p{Script=Han}/u.test(id) && /[\p{Script=Han}\w]/u.test(left + right))
      continue;
    return true;
  }
  return false;
}
export function linked(id: string, note: Note) {
  return contains(note.title, id) || contains(note.body, id);
}

export const assignment =
  /(?:[领借租拿]|取用|分[配给到]|发给).{0,8}(?:哪[套件本箱台个部辆支]|几号|编号)|(?:哪[套件本箱台个部辆支]|几号|编号).{0,6}(?:分给|领走|借给)/;
export const handback = /归还|送回|交回|何时还|什么时候还|退还|用完.{0,8}还/;
