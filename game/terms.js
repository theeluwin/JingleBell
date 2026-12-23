// Text stays plain in the engine and accessible labels. Only the visible
// text runs are styled, so particles ('은', '을', '하면') stay at body weight.
// Keep every spelling and its ink in one place. The colours belong to the
// term itself, so changing a card, an instruction or the HUD does not retint it.
const termInk = Object.freeze({
  굽쇠: 'ink',
  조율: 'pine',
  공명: 'amber',
  반발: 'wine',
  빈틈: 'teal',
  울림: 'teal',
  패링: 'amber',
  '검은 음표': 'ink',
  '황금 음표': 'amber',
  '보라 꼬리': 'plum',
  '붉은 꼬리': 'wine',
  불꽃: 'wine',
  눈보라: 'navy',
  눈덩이: 'navy',
  가시공: 'navy',
  빙하: 'navy',
  파란별: 'navy',
  파워업: 'amber',
  전기: 'navy',
  마비: 'plum',
  섬광: 'wine',
  송곳: 'navy',
  캔디: 'wine',
  음파: 'wine',
});
export const GAME_TERMS = Object.freeze(Object.keys(termInk));
const tokens = new RegExp('(' + GAME_TERMS.join('|') + ')', 'u');
const displayed = new WeakMap();

// During a hold the same line can be presented for hundreds of frames.
// Retain the original nodes for stable layout and polite live regions.
export function setGameText(node, value) {
  const text = String(value ?? '');
  if (displayed.get(node) === text) return;
  const parts = text.split(tokens);
  if (parts.length === 1) node.textContent = text;
  else
    node.replaceChildren(
      ...parts.map((word, i) => {
        if (!(i % 2)) return word;
        const strong = node.ownerDocument.createElement('strong');
        strong.className = 'game-term';
        strong.setAttribute('data-ink', termInk[word]);
        strong.textContent = word;
        return strong;
      })
    );
  displayed.set(node, text);
}
