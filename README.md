# Node.js Runtime Guide

A small learning project with a visual guide to the Node.js runtime and a runnable
HTTP server using Node's built-in `node:http` module.

## Run the Node.js Developer Operations Dashboard

Start the local operations API and scheduler in one terminal:

```sh
npm run ops-dashboard
```

In another terminal, start the Vite dashboard:

```sh
npm run dev
```

Open the local URL printed by Vite. Its `/api` requests are proxied to the
operations API on `127.0.0.1:3011`. The dashboard includes:

- A streamed log reader for `data/logs/sample-app.log`, with chunk, byte, and
  SHA-256 integrity details.
- UTF-8 `Buffer` inspection, Base64/hex conversion, AES-256-GCM encryption
  round-tripping, and SHA-256 comparison.
- System DNS lookups, recurring runtime/log/DNS jobs, and automated assertions.
- A local interactive task manager:

  ```sh
  npm run ops-cli
  ```

  Use `list`, `run <task-id>`, `toggle <task-id>`, `assert`, and `exit`.

The API binds to loopback only. Set `OPS_PORT` to change its port; set
`OPS_API_URL` to point the CLI at a different local API URL. Encryption uses a
fresh process-local key, and the dashboard does not persist submitted payloads.

## Run the learning page

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Select **Run the example** to see how
synchronous code, Promise microtasks, and timer callbacks are ordered.

## Run the Node.js server

In another terminal:

```sh
npm run start:node
```

Visit [http://localhost:3000](http://localhost:3000). The server receives an HTTP
request, runs its JavaScript handler, and sends a plain-text response. Stop it
with `Ctrl+C`.

The same server also returns sample records as JSON:

- [http://localhost:3000/students](http://localhost:3000/students) returns student details.
- [http://localhost:3000/employees](http://localhost:3000/employees) returns employee details.

## Compare Node.js and browser information

With the Node.js server running, select **Compare system info** on the learning
page to compare server-side OS/runtime details with information available to
JavaScript in your browser. The browser does not get direct access to OS memory
or files; its values come from browser APIs.

To print the Node.js system information directly in a terminal:

```sh
npm run system-info
```

## Trace JavaScript execution in V8

Run the multi-function example directly with Node.js:

```sh
npm run v8-demo
```

It calls functions, assigns local and top-level variables, iterates with `for`
and `for...of` loops, and prints a trace of the values as the program runs. With
the server running, the learning page's **Run V8 walkthrough** button shows the
same execution trace.

## Manage employee records with exported functions

Run the employee management example with:

```sh
npm run employee-demo
```

The `employees/employee-manager.cjs` module exports functions to add, search,
update, and delete in-memory employee records. It uses Node.js `EventEmitter` to
emit `employeeAdded`, `employeeUpdated`, and `employeeDeleted` events after
successful changes. `employees/main.cjs` listens for those events and prints an
activity entry alongside the employee operation results.

## Run the file-based employee management API

Start the REST API with:

```sh
npm run employee-server
```

It listens on port 3003 by default; set `PORT` to use another port. Employee
records are saved in `data/managed-employees.json`. The API supports:

- `GET /api/employees` to list employees
- `POST /api/employees` to register an employee with `name`, `email`,
  `department`, and `role`
- `GET /api/employees/:id` to retrieve one employee
- `PUT` or `PATCH /api/employees/:id` to update employee fields
- `DELETE /api/employees/:id` to delete an employee
- `GET /api/system` to view host operating-system details

Successful employee changes are persisted to the JSON file and logged through
custom employee events. Open [http://localhost:3003](http://localhost:3003) for
the employee directory webpage, where staff can add, search, edit, and delete
employee records.

## Run the large file upload dashboard

Start the upload dashboard with:

```sh
npm run upload-dashboard
```

Open [http://localhost:3004](http://localhost:3004). Drop files onto the upload
area or browse to select them. Uploads show live progress and can be paused,
resumed, or cancelled; completed files can be downloaded or deleted. Files are
streamed in 1 MiB chunks and saved under `data/uploads/`.

## Run the file compression dashboard

Start the compression dashboard with:

```sh
npm run file-compression
```

Open [http://localhost:3007](http://localhost:3007). Choose or drop one or more
files to gzip them through a Node.js `Transform` stream. The dashboard shows
streaming progress, original and compressed sizes, size savings, and a download
link for each completed `.gz` file. Compressed files are stored under
`data/compressed/` until removed from the dashboard.

## Run the binary file manager

Start the binary file manager with:

```sh
npm run binary-file-manager
```

Open [http://localhost:3008](http://localhost:3008). Upload binary files, inspect
their first 256 bytes in a hex/ASCII view, download or delete them, or write a
file from hexadecimal byte pairs. The server reads and writes file contents as
Node.js `Buffer` values and stores files under `data/binary-files/`. Files are
limited to 10 MB; the sample packet is created if it does not already exist.

## Run the image processing dashboard

Start the image dashboard with:

```sh
npm run image-processing
```

Open [http://localhost:3009](http://localhost:3009). Upload or drop PNG, JPEG,
GIF, WebP, or BMP images to preview them and inspect format, dimensions, file
size, color model, and bit depth. Image headers and bytes are processed with
Node.js `Buffer` operations; images up to 20 MB are stored in `data/images/`.
A generated landscape PNG is included as a demo image.

## Run the file chunk processing dashboard

Start the chunk processing dashboard with:

```sh
npm run file-chunk-processing
```

Open [http://localhost:3010](http://localhost:3010). Choose or drop files to
upload them in 64 KB, 256 KB, or 1 MB chunks. Each chunk is received as a
`Buffer`, validated and written to disk; the server combines the chunks in order
and verifies the reassembled file with SHA-256 before enabling its download.
Files are limited to 2 GB and are stored under `data/chunk-processing/`. A
completed sample job is included in the dashboard.

## Run the video streaming application

Start the video library and player with:

```sh
npm run video-streaming
```

Open [http://localhost:3005](http://localhost:3005). Add MP4, M4V, WebM, OGG,
OGV, or MOV videos from the page, or place them in `data/videos/`. Select a
video to play, seek, or pause it. The Node.js server supports HTTP byte-range
requests and streams only the requested file segments to the browser. A small
generated demo clip at `data/videos/stream-demo.mp4` is included in the library.

## Run the log processing dashboard

Start the dashboard with:

```sh
npm run log-dashboard
```

Open [http://localhost:3006](http://localhost:3006). Select the included
`data/logs/sample-app.log` or upload a `.log`, `.txt`, or `.jsonl` file. Search
messages, filter by severity, and page through results. The server reads files
line by line with a readable stream and returns at most 200 matching records
per request instead of loading the entire file into memory.

## Process orders with custom events

Run the order processing example with:

```sh
npm run order-demo
```

The `orders/order-processor.cjs` module emits `orderCreated`,
`paymentConfirmed`, and `orderCompleted` events as an order moves from creation
through payment to completion. The demo listens for each event and prints the
activity and final order.

## Compare CommonJS and ES Modules

The same calculator app is implemented twice with the same inputs and operations.
Run both versions one after the other:

```sh
npm run modules-demo
```

The implementations are organized separately:

- `calculator/` uses CommonJS: operation files export with `module.exports`,
  while `main.cjs` imports them with `require()`.
- `math-esm/` uses ES modules: operation files use named `export`, and
  `main.js` imports them with `import`.

Run either implementation individually with `npm run commonjs-demo` or
`npm run esm-demo`.

## Create employee and student text files

Run the filesystem example with:

```sh
npm run create-record-files
```

It uses Node.js `fs/promises` to create or overwrite `data/employees.txt` and
`data/students.txt` with sample records, then reads both files back and prints
their contents.

## Append and update text-file records

After creating the sample files, run:

```sh
npm run update-record-files
```

The script uses `appendFile` to add employee 103 and `writeFile` to update
student S202's course. It avoids adding the employee twice if run again.

## Rename and delete files

Run the file-management example with:

```sh
npm run file-operations-demo
```

The script creates an isolated temporary directory, writes a sample employee
file, renames it, reads it, and deletes it with Node.js `fs/promises`. It
verifies the deletion and removes the temporary directory afterward, leaving
the existing employee and student data files untouched.

## Compare synchronous and asynchronous file I/O

Run the comparison with:

```sh
npm run sync-async-demo
```

It creates, reads, and appends to temporary files with both the synchronous
`node:fs` methods and asynchronous `node:fs/promises` methods. The example
prints that synchronous calls complete before the next statement, while the
main thread can continue before awaited asynchronous I/O finishes. Temporary
files are removed when the example completes.

## Route HTTP requests

Start the standalone routing server with:

```sh
npm run routes-server
```

It listens on port 3001 by default. Routes are `GET /`, `GET /about`,
`GET /contact`, and `GET /services`. Known routes reject other methods with
405; unknown paths return 404. Run the request/response demonstration with
`npm run routes-demo`; it exercises the four routes, a `POST`, and an unknown
path, then shuts down its temporary server.

## Runtime concepts

- **V8** parses and executes JavaScript.
- **Node.js APIs** expose server-side capabilities such as networking and files.
- **libuv** supports asynchronous I/O, the event loop, and a worker pool.
- **The event loop** coordinates when eligible callbacks run; Promise callbacks
  are processed as microtasks.
