// Samsung fetches these before pairing. Never include HA data or camera URLs.
const pages = new Map([
  ["agenda", "Termine"], ["rooms", "Räume"], ["cameras", "Kameras"], ["energy", "Energie"]
]);

export function hubPreview(origin) {
  return { sections: [{
    title: "HA Zuhause",
    title_display_mode: "AlwaysOn",
    tiles: Array.from(pages, ([page, title], index) => ({
      title, position: index + 1, image_ratio: "16by9",
      image_url: origin + "/hub/" + page + ".jpg",
      action_data: JSON.stringify({ page }),
      is_playable: false
    }))
  }] };
}

export function hubImage(path) {
  const match = /^\/hub\/([a-z]+)\.jpg$/.exec(path);
  return match && pages.has(match[1]) ? match[1] + ".jpg" : null;
}
