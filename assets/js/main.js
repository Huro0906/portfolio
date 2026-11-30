// 라이트·다크 모드 전환. 고른 값은 브라우저에 저장한다(저장에 실패해도 전환은 동작한다).
document.querySelector(".theme-toggle")?.addEventListener("click", () => {
  const root = document.documentElement;
  const current = root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const next = current === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch (e) {}
});

// 목차에서 지금 읽고 있는 장을 강조한다. 화면 위쪽 기준선을 지난 마지막 제목이 현재 장이다.
const tocLinks = [...document.querySelectorAll(".toc a")];
const headings = [...document.querySelectorAll(".prose h2[id]")];
if (tocLinks.length && headings.length) {
  const byId = new Map(tocLinks.map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
  let ticking = false;
  const update = () => {
    ticking = false;
    let current = headings[0];
    for (const h of headings) {
      if (h.getBoundingClientRect().top <= 140) current = h;
      else break;
    }
    tocLinks.forEach((a) => a.classList.remove("active"));
    byId.get(current.id)?.classList.add("active");
  };
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener("load", update);
  update();
}
