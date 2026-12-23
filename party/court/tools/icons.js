// node party/court/tools/icons.js --list : the picture names a card's "icon" can use
const icons = require("../icons.js");
console.log(Object.keys(icons).sort().join("\n"));
