// Append a numbered entry for each public release. Retain prior entries so a
// device that missed several builds can review the entire change in one place.
// Change compatibility before shipping a format that older clients cannot use.
export const compatibility=1
export const history=[
  {
    version:1,
    title:'Control app updates on this device',
    changes:'Review changes, keep a version or return to the previous compatible app. Check saved files offline.',
    privacy:'Update checks contact the app host for public files. No journal or key is sent. Face ID verifies again after switching.',
    cost:'No AI requests or subscription fees for updates. Downloads use data.'
  }
]
