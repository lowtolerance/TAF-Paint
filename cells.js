export const W=80, H=25, blank='70 '
export const glyphs='█▓▒░▀▄▌▐■─│┌┐└┘╔═╗║╚╝╬+*#.├┤┬┴┼╠╣╦╩:'

// Only opaque, printable cells are valid for a flat project or ANSI export.
export function area(width,height){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>300||height>120)
    throw Error('Invalid size')
  return width*height
}

export function validate(cells,width=W,height=H) {
  if (!Array.isArray(cells) || cells.length!==area(width,height)) throw Error('Invalid size')
  for (const c of cells) {
    if(typeof c!=='string'||c.length!==3||!/[0-9a-f]/.test(c[0])||!/[0-7]/.test(c[1])||
        !(/[ -~]/.test(c[2])||glyphs.includes(c[2]))) throw Error('Invalid cell')
  }
  return cells
}
