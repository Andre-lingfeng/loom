import { createContext, useContext } from "react";

// The ordinary Next.js entry has the full service surface. Only the separately
// compiled, self-contained document opts into file mode.
export const StudyRuntime = createContext<"web" | "file">("web");
export const useLocalFile = () => useContext(StudyRuntime) === "file";
