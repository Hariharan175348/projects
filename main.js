const express = require("express")
const mongoose = require("mongoose")
const jwt = require("jsonwebtoken")
const bodyParser = require("body-parser")
const cors = require("cors")
const axios = require("axios")

const app = express()

// basic config
const JWT_SECRET = "mysecret"
const GEMINI_KEY = "my_gemini_key"
const MONGO_URL = "my_mongo_url"

app.use(cors())
app.use(bodyParser.json())

// user model
const UserSchema = new mongoose.Schema({
  email: String,
  password: String,
  role: { type: String, default: "user" }
})
const User = mongoose.model("User", UserSchema)

// doc model
const DocSchema = new mongoose.Schema({
  title: String,
  content: String,
  summary: String,
  tags: [String],
  author: String,
  isPublic: Boolean,
  createdAt: { type: Date, default: Date.now }
})
const Document = mongoose.model("Document", DocSchema)

// middleware
function auth(req, res, next) {
  const token = req.headers.authorization && req.headers.authorization.split(" ")[1]
  if (!token) return res.status(401).send("no token")
  try {
    const data = jwt.verify(token, JWT_SECRET)
    req.user = data
    next()
  } catch (err) {
    return res.status(403).send("invalid token")
  }
}

// gemini helpers
async function getSummary(txt) {
  let r = await axios.post("https://gemini.googleapis.com/summarize", { input: txt }, {
    headers: { Authorization: `Bearer ${GEMINI_KEY}` }
  })
  return r.data.summary
}

async function getTags(txt) {
  let r = await axios.post("https://gemini.googleapis.com/tags", { input: txt }, {
    headers: { Authorization: `Bearer ${GEMINI_KEY}` }
  })
  return r.data.tags
}

// register
app.post("/api/register", async (req, res) => {
  let { email, password } = req.body
  let u = new User({ email, password })
  await u.save()
  res.send("ok")
})

// login
app.post("/api/login", async (req, res) => {
  let { email, password } = req.body
  let u = await User.findOne({ email, password })
  if (!u) return res.status(401).send("wrong")
  let token = jwt.sign({ id: u._id, role: u.role }, JWT_SECRET)
  res.json({ token })
})

// create doc
app.post("/api/docs", auth, async (req, res) => {
  let { title, content, isPublic } = req.body
  let summary = await getSummary(content)
  let tags = await getTags(content)
  let d = new Document({
    title, content, summary, tags,
    author: req.user.id,
    isPublic
  })
  await d.save()
  res.json(d)
})

// get docs
app.get("/api/docs", auth, async (req, res) => {
  let docs = await Document.find({ $or: [{ author: req.user.id }, { isPublic: true }] })
  res.json(docs)
})

// delete doc
app.delete("/api/docs/:id", auth, async (req, res) => {
  let d = await Document.findById(req.params.id)
  if (req.user.role !== "admin" && d.author !== req.user.id) {
    return res.status(403).send("not allowed")
  }
  await Document.findByIdAndDelete(req.params.id)
  res.send("deleted")
})

// search
app.post("/api/search", auth, async (req, res) => {
  let { query } = req.body
  let docs = await Document.find()
  let r = await axios.post("https://gemini.googleapis.com/semantic-search", {
    query,
    documents: docs.map(x => x.content)
  }, {
    headers: { Authorization: `Bearer ${GEMINI_KEY}` }
  })
  res.json(r.data)
})

// qna
app.post("/api/qna", auth, async (req, res) => {
  let { question } = req.body
  let docs = await Document.find()
  let r = await axios.post("https://gemini.googleapis.com/qna", {
    question,
    context: docs.map(x => x.content)
  }, {
    headers: { Authorization: `Bearer ${GEMINI_KEY}` }
  })
  res.json({ answer: r.data.answer, sources: docs.slice(0, 3) })
})

// start
mongoose.connect(MONGO_URL).then(() => {
  app.listen(5000, () => console.log("running on 5000"))
})
