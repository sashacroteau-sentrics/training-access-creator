import {createRoot} from "react-dom/client";
import Portal from "../app/portal";
import "../app/globals.css";

createRoot(document.getElementById("root")!).render(<Portal localPreview={false} proxyAuth/>);
