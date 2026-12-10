'use strict';
// Служебные файлы в корне сайта, которые не являются страницами (у них нет шапки, корзины, canonical).
// Сейчас это файлы подтверждения прав Яндекс Вебмастера: yandex_<код>.html.
const isServiceFile = (name) => /^yandex_[0-9a-f]+\.html$/.test(require('node:path').basename(name));
module.exports = { isServiceFile };
