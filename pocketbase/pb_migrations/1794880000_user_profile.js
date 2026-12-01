/// <reference path="../pb_data/types.d.ts" />
// Additive upgrade: User profile fields on fuloos_users (display_name, bio, avatar_data, avatar_accent).
migrate(
  (app) => {
    const makeTextField = (opts) =>
      typeof TextField === "function"
        ? new TextField(opts)
        : { type: "text", ...opts };

    const users = app.findCollectionByNameOrId("fuloos_users");
    users.fields.add(makeTextField({ name: "display_name", max: 60 }));
    users.fields.add(makeTextField({ name: "bio", max: 90 }));
    users.fields.add(makeTextField({ name: "avatar_data", max: 150000 }));
    users.fields.add(makeTextField({ name: "avatar_accent", max: 16 }));
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("fuloos_users");
    users.fields.removeByName("display_name");
    users.fields.removeByName("bio");
    users.fields.removeByName("avatar_data");
    users.fields.removeByName("avatar_accent");
    app.save(users);
  },
);
