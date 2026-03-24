const fs = require("fs");
const path = require("path");
const webpack = require("webpack");

function readEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  return fs
    .readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .reduce((acc, line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        return acc;
      }

      const separatorIndex = trimmed.indexOf("=");
      if (separatorIndex === -1) {
        return acc;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim();
      acc[key] = value;
      return acc;
    }, {});
}

const env = readEnvFile(path.resolve(__dirname, ".env"));

module.exports = {
  mode: "development",
  entry: "./app.js",
  output: {
    filename: "bundle.js",
    path: path.resolve(__dirname, "dist"),
  },
  target: ["web", "es2020"],
  devtool: "source-map",
  plugins: [
    // Inject selected .env values into the browser bundle at build time.
    new webpack.DefinePlugin({
      __OPENAI_API_KEY__: JSON.stringify(env.OPENAI_API_KEY || ""),
      __AI_MODEL__: JSON.stringify(env.AI_MODEL || ""),
    }),
  ],
};
