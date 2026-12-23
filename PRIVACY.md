# Privacy

Agent Email is self-hosted. The person who deploys it is its only user, and it reads only that person's own Gmail account with the read-only Gmail permission. It cannot send, change or delete mail.

- When no registration is active, it does not read any message.
- While a registration is active, it reads the sender, subject, preview and sender checks of new mail. It does not read message bodies or attachments.
- It stores the sender, subject and preview of matched mail for up to 90 days after the mail is handled. Mail that matches nothing is deleted as soon as it has been checked.
- For a registration that describes an expected email, the sender, subject and preview are checked by Claude through the owner's own Claude account.
- It does not sell mail data, share it with anyone else, or use it for advertising or to train models.

To remove access, revoke Agent Email at https://myaccount.google.com/permissions and delete the deployed database.
