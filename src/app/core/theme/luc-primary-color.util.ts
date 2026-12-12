/** Luc's main colour: the blue of the "Cyberpunk" theme. */
export const LUC_PRIMARY_COLOR = '#3061f2';

/** The Today tag colour Luc used before; saved in existing data. */
const OLD_DEFAULT_TODAY_COLOR = '#6495ed';

/** The Inbox colour (green) Luc used before; shown as the Luc blue too. */
const OLD_DEFAULT_INBOX_COLOR = 'rgb(144, 187, 165)';

/**
 * Colour to show for a work context. The old default blue (still stored in
 * existing data) is shown as the new Luc blue, so nothing needs migrating;
 * colours the user picked stay as they are.
 */
export const resolveLucPrimaryColor = <T extends string | undefined | null>(
  color: T,
): T | string =>
  typeof color === 'string' &&
  (color.toLowerCase() === OLD_DEFAULT_TODAY_COLOR ||
    color.replace(/\s/g, '') === OLD_DEFAULT_INBOX_COLOR.replace(/\s/g, ''))
    ? LUC_PRIMARY_COLOR
    : color;
