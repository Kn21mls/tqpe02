// Opens the game-side panel formerly reached from a title item.
export async function openMenu(page, id) {
  const to = new URL('/index.html', page.url());
  to.search = new URL(page.url()).search;
  if (id === 'menu-create') to.searchParams.set('entry', 'create');
  else if (id === 'menu-join') to.searchParams.set('entry', 'join');
  else if (id === 'menu-about' || id === 'menu-help') to.searchParams.set('entry', id.slice(5));
  else if (id === 'menu-play' || id === 'menu-settings') to.hash = 'play';
  else throw new Error('Unknown game panel: ' + id);
  await page.goto(to.href);
  await page.locator('#game-lobby[data-ready]').waitFor({state: 'attached'});
  if (id === 'menu-settings') await page.locator('#menu-settings').click();
}
