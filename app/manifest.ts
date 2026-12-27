import type { MetadataRoute } from "next";

// Lets a phone add PetTrail to the home screen, which an iPhone requires for notifications.
export default function manifest(): MetadataRoute.Manifest {
  return { name: "PetTrail", short_name: "PetTrail", start_url: "/", display: "standalone", background_color: "#f1f2ee", theme_color: "#ffe23d" };
}
