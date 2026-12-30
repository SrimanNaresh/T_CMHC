// Opens the browser's print window for the page's .print-only sheet, once its pictures (the logo) are ready.
export async function printSheet() {
  await Promise.all([...document.querySelectorAll('.print-only img')].map((i) => i.decode().catch(() => {})));
  window.print();
}
