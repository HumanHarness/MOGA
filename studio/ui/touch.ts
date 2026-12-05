// Whether the Studio is worked by touch (an iPad, a phone, a browser in their idiom): no pointer rests on anything, so
// nothing may wait for a hover, and a control is at least 44 pt each way.
import { platform } from 'nsh';

export const TOUCH = !platform.desktop;
