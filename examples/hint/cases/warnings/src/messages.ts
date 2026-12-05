import { t } from '@fluentic/i18n';

t.msg('{name}', { name: String }); // placeholder-only
t.msg('Welcome {guest}'); // missing-schema
t.msg('Total {n, number}', { n: String }); // schema-type
t.text('Save', { extra: 1 }); // unused-param
t.text('Welcome to OldBrand'); // forbidden-message

export function label(name: string) {
  t.text(name); // dynamic-message
  t.text('Hello ' + name); // dynamic-message
  const interpolated = `Hello ${name}`;
  t.msg(interpolated); // dynamic-message
}
