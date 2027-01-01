import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        let paper = UIColor(red: 0xF3 / 255.0, green: 0xEE / 255.0, blue: 0xE2 / 255.0, alpha: 1.0)
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.backgroundColor = paper
        window.rootViewController = ViewController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}
