import {fileURLToPath} from "node:url";
import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";

const here=(path:string)=>fileURLToPath(new URL(path,import.meta.url));
export default defineConfig({
  root:here("./"),publicDir:here("../public/"),plugins:[react()],
  css:{postcss:{plugins:[]}},build:{outDir:here("../out/lightsail/"),emptyOutDir:true}
});
