// Shared by every page.
import '../styles/main.css';

document.querySelector('[data-year]').textContent = new Date().getFullYear();

// Mark the current page in the site navigation.
for (const link of document.querySelectorAll('.site-header nav a')) {
  if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
}

// Highlight the section being read in the table of contents.
const tocLinks = new Map(
  [...document.querySelectorAll('.toc a')].map((link) => [link.hash.slice(1), link]),
);
if (tocLinks.size > 0) {
  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries.find((e) => e.isIntersecting);
      if (!entry) return;
      for (const link of tocLinks.values()) link.removeAttribute('aria-current');
      tocLinks.get(entry.target.id).setAttribute('aria-current', 'true');
    },
    { rootMargin: '-15% 0px -75% 0px' },
  );
  for (const id of tocLinks.keys()) observer.observe(document.getElementById(id));
}
