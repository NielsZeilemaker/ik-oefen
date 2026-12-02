// www.ik-oefen.nl → https://ik-oefen.nl, same path and query (301)
export default {
  fetch(request) {
    const url = new URL(request.url);
    url.protocol = "https:";
    url.hostname = "ik-oefen.nl";
    return Response.redirect(url.toString(), 301);
  },
};
