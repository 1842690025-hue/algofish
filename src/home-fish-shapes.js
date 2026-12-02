import { sampleClassicShape } from './fish-shape.js';

// The existing tropical fish mask from fish.js, adapted from the MIT-licensed
// ASCII Sharks reference. See vendor/ASCII-FISH-LICENSE.txt.
// Plain mask data lets the homepage load independently from the Three.js scene.
const TROPICAL_MASK = [
  '                   .::t:',
  '               ..:tt',
  '            ..:tSS',
  '       ::tt::tXS:',
  '    tSt:tXt::tXt:',
  ' :tXXt::SXt::SXt:      ..',
  ':::SX::::XX:::XXt..::::::',
  ' .:Xt::::XS::tXX:ttX:::::',
  '   tt:::tXtt:S8S::tt:::::',
  '    ::::SXtt:XX:::  ::::.',
  '     .t::t::tXt:::    ::.',
  '     :     :SX::::       .',
  '            SX:::',
  '      .      SS::',
  '       .       S:',
  '                t:.',
];

const PUFFER_MASK = [
  '               .     .',
  '           .    +   +   .',
  '            +  .+...+.  +',
  '         .  .++#######++.  .',
  '          +.+####ooo####+.+',
  '          .+####ooooo####+.',
  '  +.      +###ooooooo#@##++  .',
  ' ++##.   .+##oooooo###o###+.+.',
  '.++###. .++##ooooo########+.',
  ' ++####++++##oooo########+++#.',
  '  ++##+++++##oooo########+++#+',
  '   .++   .+###oo#########++##.',
  '          .+#####++#####+.',
  '          ++.+#########+.+',
  '         .   .++#####++.  .',
  '            +  .+...+.  +',
  '           .    +   +   .',
  '               .     .',
];

const SEAHORSE_MASK = [
  '         ..+',
  '        .++##+.',
  '        +###o###.',
  '       .+###@#####++.',
  '       +#######++++++.',
  '      .+#####+.   ...',
  '      +######+',
  '     .++#####+.',
  '   ..+#+#####++.',
  '  .+++#+######++.',
  '  .+++++###o###++.',
  '   .++++##ooo###+.',
  '     .++###oo##+.',
  '       .++#oo#+.',
  '         .+##+.',
  '          +##.',
  '          +##.',
  '           ##+.  .+.',
  '           .##++.+#+.',
  '            .+#####+.',
  '              .+++.',
];

const ANGLER_MASK = [
  '                          ..+*.',
  '                     ..++++.',
  '                   .++.',
  '                  .+.',
  '                  +.',
  '               ...++....',
  '             .++########+++.',
  '           .++######oooo###++.',
  '          .+######oooooo#@##++.',
  '  .++..  .+######ooooo########++++.',
  '   +##+++########ooo#############+.',
  '    +#########oo################++',
  '    .++#########oo#####++.. . . .',
  '    +############o####+.',
  '   +##++########oo####+. . .  .+.',
  '  .++.. .+#####oooo####++++++++##+.',
  '          .+#####ooooo##########+.',
  '           .++######ooo#######++.',
  '             .+++###########++.',
  '                ...++++++...',
];

const SWORDFISH_MASK = [
  ' .           .',
  ' .+           .+.',
  '  .+.         .+#+.',
  '   .+..       .+###+.',
  '    .++..      .+####+.',
  '     .+++..    .+######++..',
  '      .+###+++++####oooo###++.',
  '       .++#######oooooo##@##++.',
  '        .+######oooooo#######+++++++++....',
  '      .++#####+.++###########++..',
  '     .+##++..       .+#####++.',
  '    .++..            .+##++.',
  '   .++                 .++.',
  '  .+.                   .+.',
  ' .+.                     .',
  ' .',
];

const HAMMERHEAD_MASK = [
  '    ..++++++++...........++++++++..',
  '   .+##@###++++++#####++++++###@##+.',
  '   .++########ooooooooooooo########++.',
  '     ..++++++####ooooooo####++++++..',
  '                +##ooo##+',
  '               .+##ooo##+.',
  '              .++##ooo##++.',
  '            .+++###ooo###+++.',
  '          .+++#####ooo#####+++.',
  '        .+++######ooooo######+++.',
  '      .+++##++.+###ooo###+.++##+++.',
  '     .+++..     +##ooo##+     ..+++.',
  '                .+##o##+.',
  '                 +##o##+',
  '               .++##o##++.',
  '             .+++#+###++#+++.',
  '                  +###+',
  '                  .+#+.',
  '                   +#+',
  '                   +#+.',
  '                  .###++.',
  '                 .+#. .+++.',
  '                .++     .++.',
  '               ..         ..',
];

const LIONFISH_MASK = [
  '       .    .    .   .',
  '   .   +    +    +   +   .',
  '   +.   +    +   +   +   +   .',
  '    ++   +    +   +   +   +  +',
  '     ++   +   ++  +   ++  +  +',
  '      ++   ++  +  ++   +  ++ +',
  ' .     ++   ++ ++  ++  ++ ++ +.',
  ' ++.    ++   ++ ++  ++  ++ ++#.',
  '.+##.    .+.  ++ ++  ++ ++#++##.',
  ' +#oo##.  .++..++ ++  ++##oo#@##.',
  '  .+#oo##+..+++.+##++##oo###o####+.',
  '     .+##oo##++++++##oo##oo#o######+.',
  '       .+#####++##oo##oo##oo####++.',
  '     .++###++..+##oo##oo##oo#####.',
  '    .++###++  ++ +##oo##oo###++.',
  '  .++##++.  ++ +. .+++++++..',
  ' .++++.   .++ ++ ++ ++ ++.',
  ' .+..    .++ ++ ++ ++ ++.',
  ' .      .+. .+  +. +. +.',
  '       .+   +   +  .',
  '       .    .   .',
];

const EEL_MASK = [
  '                        .',
  '                    .....',
  '                  .+#####+..',
  '                 .+#o###o##+..',
  '               ..+###########+. .    .+++',
  '              .+o##+.....+##o##+....+##@##.',
  '              .#o#.       .#############o##',
  '              ##.           .+##o###o####+.',
  '            .##               .######+++.',
  '.+        .#o#.                ...++.',
  ' .+.     +###.',
  '   #o###o##',
  '     .+++.',
];

const MASK_SHADES = { '.': .29, '+': .46, '#': .63, o: .79, '@': .92, '*': 1 };
const TROPICAL_SHADES = { '.': .27, ':': .45, t: .58, S: .71, X: .84, 8: .94 };

function centered(cells) {
  const xValues = cells.map(cell => cell.x);
  const yValues = cells.map(cell => cell.y);
  const centerX = (Math.min(...xValues) + Math.max(...xValues)) / 2;
  const centerY = (Math.min(...yValues) + Math.max(...yValues)) / 2;
  return cells.map(cell => ({ ...cell, x: cell.x - centerX, y: cell.y - centerY }));
}

function cellsFromMask(rows, shades = MASK_SHADES) {
  const cells = [];
  rows.forEach((row, y) => {
    Array.from(row).forEach((mark, x) => {
      const shade = shades[mark];
      if (shade === undefined) return;
      const cell = { x, y, shade };
      if (mark === '@') cell.glyph = 'o';
      if (mark === '*') cell.glyph = '*';
      cells.push(cell);
    });
  });
  return centered(cells);
}

function coldFishCells() {
  const cells = [], hit = {};
  const width = 35;
  for (let y = -9; y <= 9; y++) {
    for (let x = 0; x < width; x++) {
      const along = 1 - (x + .5) / width;
      if (!sampleClassicShape(along, y / width, 0, Math.sign(y), 0, 0, hit)) continue;
      const shade = hit.hitFlag === 5 ? .92 : Math.max(.16, hit.hitShade);
      const cell = { x, y, shade };
      if (hit.hitFlag === 5 && y < 0) cell.glyph = 'o';
      cells.push(cell);
    }
  }
  return centered(cells);
}

const tropicalCells = cellsFromMask(TROPICAL_MASK, TROPICAL_SHADES).map(cell => ({ ...cell, x: -cell.x }));

export const HOME_FISH_SHAPES = [
  { id: 'tropical', label: '热带鱼', cells: tropicalCells },
  { id: 'cold', label: '冷水鱼', cells: coldFishCells() },
  { id: 'swordfish', label: '剑鱼', cells: cellsFromMask(SWORDFISH_MASK) },
  { id: 'hammerhead', label: '锤头鲨', cells: cellsFromMask(HAMMERHEAD_MASK), vertical: true },
  { id: 'puffer', label: '河豚', cells: cellsFromMask(PUFFER_MASK) },
  { id: 'lionfish', label: '狮子鱼', cells: cellsFromMask(LIONFISH_MASK) },
  { id: 'seahorse', label: '海马', cells: cellsFromMask(SEAHORSE_MASK), vertical: true },
  { id: 'eel', label: '海鳗', cells: cellsFromMask(EEL_MASK) },
  { id: 'angler', label: '鮟鱇鱼', cells: cellsFromMask(ANGLER_MASK) },
];
