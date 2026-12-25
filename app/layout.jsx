import "./style.css";
export const metadata = { title: "Relay · Rental management" };
export const viewport = { themeColor: "#0f1d36", viewportFit: "cover" };
export default function Layout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
