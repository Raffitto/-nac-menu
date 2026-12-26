"use strict";

const path = require("path");

function componentName(filename) {
  const base = path.parse(filename).name.replace(/[^a-zA-Z0-9]+/g, " ");
  const pascal = base.replace(/(^|\s)([a-zA-Z0-9])/g, (_, __, char) => char.toUpperCase()).replace(/\s+/g, "");
  return `Svg${pascal || "Asset"}`;
}

module.exports = {
  process(src, filename) {
    const assetFilename = JSON.stringify(path.basename(filename));
    if (filename.endsWith(".svg")) {
      const name = componentName(filename);
      return `const React = require("react");
module.exports = {
  __esModule: true,
  default: ${assetFilename},
  ReactComponent: React.forwardRef(function ${name}(props, ref) {
    return React.createElement("svg", Object.assign({}, props, { ref }));
  }),
};`;
    }
    return `module.exports = ${assetFilename};`;
  },
};
