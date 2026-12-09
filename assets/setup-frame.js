(() => {
  const params = new URLSearchParams(location.search);
  const point = params.get('point');
  if (window.parent === window || params.get('setup') !== '1' || !point) return;
  const view = params.get('setupView');
  window.EdPVZSetupFrame = { point, view };

  // Keep the original forms and status messages while removing duplicate page chrome.
  const app = location.pathname.split('/')[2];
  const hidden = {
    account: view === 'access' ? [
      'main > :not(#owner):not(#status):not(#auth):not(#profileLoad)',
      '#owner > :not(#profile-requests)', '#standalone-account-nav'
    ] : ['.pvz-person-profile > button:first-child'],
    users: ['#standaloneHome'],
    operations: ['main > .panel.pink', '#app > .nav', '#app > .point-picker'],
    control: ['.control-page-nav', '.market-intro', '.market-dashboard', '.main-nav', '.round-add'],
    'shift-control': ['main > header', '.shift-hero', '#point-tiles', 'label[for="point"]', '#reports', '#history'],
    consumables: ['.supply-hero', '#standalone-home', '#point-tiles', '#add-point'],
    tasks: ['main > header', '#pick'],
    surveillance: ['.camera-page > nav', '.camera-page > header']
  }[app] || [];
  const style = document.createElement('style');
  style.textContent = hidden.length ? hidden.join(',') + '{display:none!important}' : '';
  if (app === 'account' && view === 'access') {
    style.textContent += '#owner:not(.hidden) > #profile-requests{display:block!important}';
  }
  document.head.append(style);
})();
