import { isOpen } from '../panels';

export const PROPERTIES = 'properties';
// The same editor moves inline when its panel is closed or behind another panel.
export const propsInPanel = () => isOpen(PROPERTIES);
