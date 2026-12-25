import { createRoot } from "react-dom/client";
import { gunzipSync } from "fflate";
import StudyPage from "../../app/study/page";
import { StudyRuntime } from "../../components/study/runtime";
import { setPdfWorkerSource } from "../../lib/kb/pdf";

const worker = document.getElementById("pdf-worker")!;
const bytes = Uint8Array.from(atob(worker.textContent!), (x) => x.charCodeAt(0));
worker.remove();
const uncompressed = new Uint8Array(gunzipSync(bytes));
setPdfWorkerSource(URL.createObjectURL(new Blob([uncompressed], { type: "text/javascript" })));
createRoot(document.getElementById("loom")!).render(
  <StudyRuntime.Provider value="file">
    <StudyPage />
  </StudyRuntime.Provider>,
);
