// Text translation language snapshots, verified 2026-12-02.
// DeepL GET /v3/languages?resource=translate_text (stable), by usable_as_source and usable_as_target.
export const deeplSourceLanguages = new Set(
  `ace af an ar as ay az ba be bg bho bn br bs ca ceb ckb cs cy da de el en eo es et eu fa fi fr ga
gl gn gom gu ha he hi hr ht hu hy id ig is it ja jv ka kk kmr ko ky la lb lmo ln lt lv mai mg mi
mk ml mn mr ms mt my nb ne nl oc om pa pag pam pl prs ps pt qu ro ru sa scn sk sl sq sr st su sv
sw ta te tg th tk tl tn tr ts tt uk ur uz vi wo xh yi yue zh zu`.split(/\s+/),
);

export const deeplTargetLanguages = new Set([
  ...deeplSourceLanguages,
  ...'de-ch de-de en-gb en-us es-419 es-es fr-ca fr-fr pt-br pt-pt zh-hans zh-hant'.split(' '),
]);

// The include=beta snapshot returned no beta-only text translation languages.
export const deeplBetaSourceLanguages = new Set<string>();
export const deeplBetaTargetLanguages = new Set<string>();

// Google Cloud Translation Basic v2, including aliases in https://docs.cloud.google.com/translate/docs/languages#nmt
export const googleLanguages = new Set(
  `ab ace ach af ak alz am ar as awa ay az ba ban bbc be bem bew bg bho bik bm bn br bs bts btx bua
ca ceb cgg chm ckb cnh co crh crs cs cv cy da de din doi dov dv dz ee el en eo es et eu fa ff fi
fil fj fr fr-ca fr-fr fy ga gaa gd gl gn gom gu ha haw he hi hil hmn hr hrx ht hu hy id ig ilo is
it iw ja jv jw ka kk km kn ko kri ktu ku ky la lb lg li lij lmo ln lo lt ltg luo lus lv mai mak
mg mi min mk ml mn mni-mtei mr ms ms-arab mt my ne new nl no nr nso nus ny oc om or pa pa-arab
pag pam pap pl ps pt pt-br pt-pt qu rn ro rom ru rw sa scn sd sg shn si sk sl sm sn so sq sr ss
st su sv sw szl ta te tet tg th ti tk tl tn tr ts tt ug uk ur uz vi xh yi yo yua yue zh zh-cn
zh-tw zu`.split(/\s+/),
);
