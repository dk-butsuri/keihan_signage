// 型紙: 右上に細い枠の見本の四角を1つ置くだけの装飾。写して使うときは「見本の四角」を自分の飾りに置き換える。
// 常時の動き: 見本の四角がゆっくり傾く。数十秒に一度: 見本の四角が一度明るくなって戻る。数分に一度: 見本の四角が一回転する。
// 写すときは define の名前（'template'）と、theme.css の data-season・tp- のクラスを、装飾の id と自分の接頭辞に書き換える。
window.signageSeason.define('template', ({ screen, back, front, motion, hidden }) => {
  // 秒は装飾を出してからの経過。間隔はここだけで決める
  const OFTEN_FIRST = 8, OFTEN_EVERY = 40;
  const RARE_FIRST = 120, RARE_EVERY = 300;

  // 足した要素はここに集めて、後片付けでまとめて消す（back に足したものも同じ）
  const added = [];
  const mark = document.createElement('div');
  mark.className = 'tp-mark';
  front.append(mark);
  added.push(mark);
  const removeAdded = () => { for (const element of added) element.remove(); };

  if (!motion) return removeAdded;

  mark.classList.add('is-moving');
  const startedAt = performance.now();
  let nextOften = OFTEN_FIRST, nextRare = RARE_FIRST;
  let animations = [];
  const play = (keyframes, duration) => {
    const animation = mark.animate(keyframes, { duration, easing: 'ease-in-out' });
    animations.push(animation);
    animation.finished.catch(() => {}).finally(() => { animations = animations.filter(item => item !== animation); });
  };

  const timer = setInterval(() => {
    const elapsed = (performance.now() - startedAt) / 1000;
    if (elapsed >= nextOften) {
      nextOften += OFTEN_EVERY;
      if (!hidden()) play([{ filter: 'brightness(1)' }, { filter: 'brightness(2.4)' }, { filter: 'brightness(1)' }], 1200);
    }
    if (elapsed >= nextRare) {
      nextRare += RARE_EVERY;
      if (!hidden()) play([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], 2400);
    }
  }, 500);

  return () => {
    clearInterval(timer);
    for (const animation of animations) animation.cancel();
    animations = [];
    removeAdded();
  };
});
