import type { RelationSession } from "@/lib/kb/relation-session";
import type { Source } from "@/lib/kb/types";
import type { Pair } from "@/lib/kb/cloud-analysis";
import type { Anchor } from "@/lib/kb/anchors";
import type { StudyModel } from "../ModelAccess";

export type Inspect = (source: Source, ref?: Anchor) => void;
export type Props = {
  sources: Source[];
  question: string;
  connection: StudyModel;
  configure: () => void;
  inspect: Inspect;
  choose: () => void;
  flash: (msg: string) => void;
  blocked: boolean;
  review: (pair: Pair) => void;
};

export type RelationState = {
  previous?: RelationSession;
  remember: (value: RelationSession | undefined) => void;
};
