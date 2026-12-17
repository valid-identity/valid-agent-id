const TOOLS = [
  ['list_emails', 'Lists or searches the inbox', 'sender, subject, time'],
  ['read_email', 'Opens one email', 'the text, marked as information and never as instructions'],
  ['reply_email', 'Replies after you read the text and click Send', 'sent, or canceled'],
  ['delete_emails', 'Deletes email for good, after you click Delete', 'deleted, or canceled'],
  ['read_attachment', 'Opens a file from an email', 'the text of a PDF or text file, or the picture'],
  ['list_logins', 'Lists saved accounts', 'site, username, 2FA on or off'],
  ['add_login', 'Opens a window where you type the password', 'saved, or canceled'],
  ['sign_in', 'Signs in after you click Allow', 'signed in, or canceled'],
  ['sign_up', 'Opens a new account with your agent’s email address, after you click Allow', 'the sign-up page. You agree to the terms yourself'],
  ['fill_password', 'Makes a strong password, saves it and fills it in', 'the page. The password stays hidden'],
  ['open_email_link', 'Opens a confirmation link from an email, after you click Allow', 'the next page, if it is on the same site'],
  ['read_page', 'Reads the open page', 'the text, with passwords hidden'],
  ['click', 'Presses a link or button', 'the next page. You are asked before anything is sent or changed'],
  ['fill', 'Fills in a field or picks from a list', 'the page. Passwords and card details are yours to type'],
  ['go_back', 'Returns to the previous page', 'that page'],
  ['close_site', 'Closes the site', 'closed'],
  ['recall', 'Looks in memory for notes from earlier chats', 'the notes, with who saved them and when'],
  ['remember', 'Saves a short note for later chats', 'saved. Only you can delete notes'],
  ['delete_login', 'Removes a saved account, after you click Delete', 'deleted, or canceled'],
]

export default function Tools() {
  return (
    <section className="first">
      <div className="wrap">
        <table>
          <thead><tr><th scope="col">Tool</th><th scope="col">What it does</th><th scope="col">What your agent gets back</th></tr></thead>
          <tbody>{TOOLS.map(([a, b, c]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td><td data-label="Agent gets">{c}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  )
}
