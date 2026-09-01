/**
 * WAI-ARIA tabs with roving tabindex. Tabs are identified by data-*-tab attributes;
 * `onSelect` receives the selected id. Works for horizontal and vertical lists.
 */
export function initTabs(list: HTMLElement, onSelect: (id: string) => void): void {
  const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const idOf = (tab: HTMLElement): string => {
    const key = Object.keys(tab.dataset).find((k) => k.endsWith('Tab'));
    return key ? (tab.dataset[key] ?? '') : '';
  };
  const select = (tab: HTMLButtonElement, focus = false): void => {
    for (const t of tabs) {
      const selected = t === tab;
      t.setAttribute('aria-selected', String(selected));
      t.tabIndex = selected ? 0 : -1;
    }
    if (focus) tab.focus();
    onSelect(idOf(tab));
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      let next = -1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = tabs.length - 1;
      if (next >= 0) {
        e.preventDefault();
        select(tabs[next]!, true);
      }
    });
  });
}
