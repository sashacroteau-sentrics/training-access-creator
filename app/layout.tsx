import type { Metadata } from "next";
import {portalName} from "../lib/portal-name.mjs";
import "./globals.css";
export const metadata: Metadata = {title:portalName, icons:{icon:"/assets/sentrics-icon.png"}, description:"Set up community learning access and download training guides."};
export default function Layout({children}:{children:React.ReactNode}){ return <html lang="en"><body>{children}</body></html>; }
