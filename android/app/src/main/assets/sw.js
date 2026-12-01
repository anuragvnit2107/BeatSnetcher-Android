/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "7ab2767586f245a7bb5114415e44f7c7"
  }, {
    "url": "pwa-512x512.png",
    "revision": "acbcb3529f91133bf61d04be5dc1dd61"
  }, {
    "url": "pwa-192x192.png",
    "revision": "d10996a94405b1de99a8e836c1ce5fed"
  }, {
    "url": "index.html",
    "revision": "147f85af98c8a49f618c02f26765eda3"
  }, {
    "url": "icon.svg",
    "revision": "671787c91b58d8b908be38e749d2994a"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "ed4a9c82c41b31cad9464fa8550e8627"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/index-qB_Q2hB_.css",
    "revision": null
  }, {
    "url": "assets/index-DtmwwJ1w.js",
    "revision": null
  }, {
    "url": "assets/beatsnetcher-logo-light.png",
    "revision": null
  }, {
    "url": "assets/beatsnetcher-logo-dark.png",
    "revision": null
  }, {
    "url": "assets/beatsnetcher-icon-light.png",
    "revision": null
  }, {
    "url": "assets/beatsnetcher-icon-dark.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_8734b9ba.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_4917f33e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/BeatSnetcher_Glassmorphism_Logo_Duo_45c3a734.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "ed4a9c82c41b31cad9464fa8550e8627"
  }, {
    "url": "icon.svg",
    "revision": "671787c91b58d8b908be38e749d2994a"
  }, {
    "url": "pwa-192x192.png",
    "revision": "d10996a94405b1de99a8e836c1ce5fed"
  }, {
    "url": "pwa-512x512.png",
    "revision": "acbcb3529f91133bf61d04be5dc1dd61"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "7ab2767586f245a7bb5114415e44f7c7"
  }, {
    "url": "manifest.webmanifest",
    "revision": "3f37aabe4721586138857b5b37a48572"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
