export const W=80, H=25, blank='70 '
export const glyphs='█▓▒░▀▄▌▐■─│┌┐└┘╔═╗║╚╝╬+*#.├┤┬┴┼╠╣╦╩:'

// Only opaque, printable cells are valid for a flat project or ANSI export.
export function validate(cells) {
  if (!Array.isArray(cells) || cells.length!==W*H) throw Error('Invalid size')
  for (const c of cells) {
    if(typeof c!=='string'||c.length!==3||!/[0-9a-f]/.test(c[0])||!/[0-7]/.test(c[1])||
        !(/[ -~]/.test(c[2])||glyphs.includes(c[2]))) throw Error('Invalid cell')
  }
  return cells
}
