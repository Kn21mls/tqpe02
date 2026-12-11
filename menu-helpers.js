// Opens a main-menu item once the menu script has wired itself. Dispatching the click works on phones too,
// where the menu column is hidden while a screen is open.
export async function openMenu(page, id) {
  await page.locator('#game-lobby[data-ready]').waitFor({state: 'attached'});
  await page.locator('#' + id).dispatchEvent('click');
}
