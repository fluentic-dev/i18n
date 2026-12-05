import { t } from '@fluentic/i18n';
import { section } from './section';

t.text(); // missing-message
t.text('Hello {name}'); // missing-param
t.msg('Bye {name}', { name: 'Ada' }); // invalid-schema
t.text('Hello {guest}', { guest: String }); // schema-as-value
t.text('Total {n, number}', { n: 'two' }); // param-type
t.text('Open {link}', { link: <a /> }); // param-type
t.jsx('{unclosed'); // invalid-icu
t.context(section).text('Save'); // extraction: cross-file context
let child = 'form';
child = getContext();
t.context('account')(child).msg('Apply'); // extraction: reassigned context
t.meta({ screen: 1 }).msg('Screen');
t.meta({ screen: 2 }).msg('Screen'); // conflicting-metadata

declare function getContext(): string;
