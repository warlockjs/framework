import type { FeatureDefinition } from "./types";

export const mongodbFeature: FeatureDefinition = {
  description: "Installs mongodb driver for database driver (Cascade Package)",
  dependencies: {
    mongodb: "~7.9.1",
  },
};
