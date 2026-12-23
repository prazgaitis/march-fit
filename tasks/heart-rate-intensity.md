# Hi-Intensity needs heart rate

**Date:** 2026-12-23

The rules say Hi-Intensity Cardio is above 75% of max heart rate, but imports never checked. Some Strava types went straight to Hi-Intensity.

- [x] Imports go to Lo-Intensity unless the whole workout averaged above 75% of max heart rate
- [x] Same rule for Strava, Apple Health and the Strava preview
- [x] Optional max heart rate setting on web and iPhone, with a suggested range from the age decade
- [x] Ask for and store an age decade instead of an exact age
- [x] Read heart rate from Apple Health, without saving it
- [x] Import HIIT, cross training, mixed cardio, stairs, core and Pilates from Apple Health

## Notes
- Activity types are set per challenge, so settings and permission text never name one. The rule only applies where a challenge has both a high- and a low-intensity type.
- No max heart rate means Lo-Intensity. The age range only suggests a number, it never upgrades a workout.
- Lifting, core and Pilates are never upgraded from Lo-Intensity.
- Max heart rate is in its own table because other members' screens can load `users` records.
- Matching between Strava and Apple Health now checks both intensity categories, so one workout can't count twice when the two measure heart rate differently.
- Changing the setting doesn't rescore earlier workouts.
- Exact ages saved before this stay until the member saves a new range. They are rounded down whenever they are read here.
- The iPhone build needs this server version, so deploy the web first.
