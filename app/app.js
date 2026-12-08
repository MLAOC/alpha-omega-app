// Insère un symbole mathématique à l'endroit du curseur. Sans ce script, tout marche quand même.
for (const barre of document.querySelectorAll('.symboles')) {
  const zone = barre.closest('form').querySelector('textarea');
  barre.hidden = false;
  barre.addEventListener('click', (e) => {
    const s = e.target.dataset.symbole;
    if (!s) return;
    zone.setRangeText(s, zone.selectionStart, zone.selectionEnd, 'end');
    zone.focus();
  });
}
