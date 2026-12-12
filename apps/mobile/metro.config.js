// Metro for the NIBIRU Expo app. Also bundles the shared code in ../../packages/shared (types, geo, UI strings),
// which has no npm imports of its own.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, "../../packages/shared")];
module.exports = config;
