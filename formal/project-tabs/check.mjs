import { check } from '../tlc.mjs';

check(import.meta.dirname, 'ProjectTabs', { ProjectTabs: 'pass', StalePin: 'Current violated' });
