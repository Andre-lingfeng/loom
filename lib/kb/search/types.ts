import type { Source } from "../types.ts";
import type { Term } from "../retrieval-terms.ts";

export type Document = Pick<Source, "id" | "title" | "text">;

export interface Ranked {
  sourceId: string;
  score: number;
  /** 命中的不同查询概念数；同一概念的多个变体只计一次。 */
  hits: number;
  snippet: string;
  /** Explanations are query fragments, never quotes or claims of sufficiency. */
  matchedQuestion?: string;
  unmatched?: string[];
  multipleRequests?: boolean;
}

export type Candidate = {
  doc: Document;
  title: string;
  body: string;
  scope?: (text: string) => { index: number; site?: string; unit?: string }[];
  /** Satisfied notice slots. A site key distinguishes repeated requests for several locations. */
  groups: Map<number, string | undefined>;
  jointQuote?: string;
  pairedId?: string;
  nearby?: number;
  matched: Set<Term>;
  focus: Set<Term>;
  score: number;
};
