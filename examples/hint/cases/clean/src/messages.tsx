import '@fluentic/i18n/react';
import { t as tr } from '@fluentic/i18n';
import { account } from './descriptors';

// Trace immutable strings and scope aliases within this file.
const section = 'settings';
const prefix = 'pro';
const child = `${prefix}file`;
const parent = tr.context(section);
const alias = parent;
const profile = alias(child);
const action = 'Save' + ' changes';
export const save = profile.note('Button label').meta({ screen: 'profile' }).msg(action);

// Imported descriptors, bound descriptors, and JSX callbacks are valid runtime inputs.
const welcome = tr.msg('Hello {name}', { name: String });
export const hello = tr.text(tr.msg(welcome, { name: 'Ada' }));
export const heading = tr.jsx(() => <h1>{tr.text(account)}</h1>);
export const link = tr.jsx('Open <link>settings</link>', { link: tr.tag((parts) => parts.join('')) });
export const count = tr.text('{n, plural, one {One file} other {# files}}', { n: 3 });
export const price = tr.text('{amount, number}', { amount: 12 });
export const created = tr.text('Created {day, date}', { day: new Date() });
export const multiline = tr.text('First{break}Second');

export function renderUnrelated(tr: { text(value: string): string; }, input: string) {
  return tr.text(input);
}
