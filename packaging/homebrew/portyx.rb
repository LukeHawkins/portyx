class Portyx < Formula
  desc "New-tab dashboard for Safari backed by an always-on local daemon"
  homepage "https://github.com/LukeHawkins/portyx"
  url "https://github.com/LukeHawkins/portyx/releases/download/v0.1.0/portyx-0.1.0-darwin-arm64.tar.gz"
  # ops/update-formula.ts sets the url and the sha256 for each release
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"
  license "MIT"

  depends_on arch: :arm64
  depends_on "media-control"
  depends_on macos: :ventura

  def install
    bin.install "portyx"
  end

  service do
    run [opt_bin/"portyx", "serve"]
    keep_alive true
    log_path var/"log/portyx.log"
    error_log_path var/"log/portyx.log"
    # The daemon runs media-control (Homebrew), lsof and sips (system).
    environment_variables PATH: "#{HOMEBREW_PREFIX}/bin:#{HOMEBREW_PREFIX}/sbin:/usr/bin:/bin:/usr/sbin:/sbin"
  end

  def caveats
    <<~EOS
      Start the daemon:
        brew services start portyx

      Set the Safari homepage to:
        http://localhost:5050

      Check the setup:
        portyx doctor

      Customisation lives in ~/.config/portyx
      Private data lives in ~/Library/Application Support/portyx
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/portyx version")

    port = free_port
    ENV["DAEMON_PORT"] = port.to_s
    ENV["PORTYX_CONFIG_DIR"] = (testpath/"config").to_s
    ENV["PORTYX_CACHE_DIR"] = (testpath/"cache").to_s
    ENV["PORTYX_RICE_DIR"] = (testpath/"rice").to_s
    ENV["PORTYX_DISABLE_REMINDERS"] = "1"

    pid = spawn bin/"portyx", "serve", [:out, :err] => (testpath/"serve.log").to_s
    begin
      health = ""
      30.times do
        sleep 1
        health = Utils.popen_read("curl", "-s", "http://127.0.0.1:#{port}/api/health")
        break if health.include?('"status":"ok"')
      end
      assert_match '"status":"ok"', health
    ensure
      Process.kill("TERM", pid)
      Process.wait(pid)
    end
  end
end
