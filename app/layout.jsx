import "./style.css";
// Without `formatDetection` an iPhone makes a link of each number that could be a phone number,
// an order's or an amount too, inside text that the page still changes.
export const metadata = {
  title: "Relay · Rental management",
  formatDetection: { telephone: false },
};
export const viewport = { themeColor: "#0f1d36", viewportFit: "cover" };
export default function Layout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
