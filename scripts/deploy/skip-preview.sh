#!/bin/bash
# Vercel's ignored build step: exit 0 skips the build, anything else builds.
# Each preview also uses one of the Convex team's 40 deployments, so branches
# that only touch the iPhone app or task notes don't get one.
# If anything here fails, build.

[ "$VERCEL_ENV" = "preview" ] || exit 1
cd "$(dirname "$0")/../.." || exit 1

# Vercel's clone is shallow and only has the branch.
git fetch --quiet --depth=200 "https://github.com/$VERCEL_GIT_REPO_OWNER/$VERCEL_GIT_REPO_SLUG.git" main || exit 1
base=$(git merge-base FETCH_HEAD HEAD) || exit 1
git diff --quiet "$base" HEAD -- . ':(exclude)apps/ios' ':(exclude)tasks' || exit 1

echo "Only the iPhone app or task notes changed. Skipping the preview."
