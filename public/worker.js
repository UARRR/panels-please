import { detect } from "./detector.js";

// Tabs opened during the dropdown removal send ImageData directly.
self.onmessage = ({ data }) => self.postMessage(detect(data.image ?? data));
