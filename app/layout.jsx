import "./style.css";
// Without `formatDetection` an iPhone makes a link of each number that could be a phone number,
// an order's or an amount too, inside text that the page still changes.
export const metadata = {
  title: "Relay · Rental management",
  formatDetection: { telephone: false },
};
// Around the page a phone shows the color of the head of the staff's app (--accent in
// style.css); a store sets its own (look.js).
export const viewport = { themeColor: "#34215d", viewportFit: "cover" };
export default function Layout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
