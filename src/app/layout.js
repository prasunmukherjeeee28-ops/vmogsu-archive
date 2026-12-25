import "./globals.css";
import ServiceWorkerRegister from "../components/ServiceWorkerRegister.js";

export const metadata = {
  title: "VMOGSU ARCHIVE — TikTok URL & IST Date Finder",
  description:
    "Collect publicly accessible TikTok video URLs for @vmogsurmom (Humble mogger) and search them by upload date in IST (Asia/Kolkata).",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "VMOGSU ARCHIVE",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1224",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
