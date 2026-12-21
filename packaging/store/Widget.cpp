// UWP companion. Only two predefined parameter groups can reach the desktop app.
#include <windows.h>
#include <winrt/Windows.ApplicationModel.h>
#include <winrt/Windows.ApplicationModel.Activation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Globalization.h>
#include <winrt/Windows.UI.h>
#include <winrt/Windows.UI.Core.h>
#include <winrt/Windows.UI.Xaml.h>
#include <winrt/Windows.UI.Xaml.Controls.h>
#include <winrt/Windows.UI.Xaml.Controls.Primitives.h>
#include <winrt/Windows.UI.Xaml.Media.h>
#include <winrt/Windows.UI.Xaml.Media.Imaging.h>
#include <winrt/Windows.UI.Xaml.Interop.h>
#include <winrt/Microsoft.Gaming.XboxGameBar.h>

using namespace winrt;
using namespace Windows::ApplicationModel;
using namespace Windows::ApplicationModel::Activation;
using namespace Windows::UI::Xaml;
using namespace Windows::UI::Xaml::Controls;
using namespace Microsoft::Gaming::XboxGameBar;

static auto brush(uint8_t r, uint8_t g, uint8_t b) {
    return Media::SolidColorBrush(Windows::UI::Color{255, r, g, b});
}

static fire_and_forget request(Button button, TextBlock message, bool stop, bool fr) {
    try {
        button.IsEnabled(false);
        co_await FullTrustProcessLauncher::LaunchFullTrustProcessForCurrentAppAsync(stop ? L"Stop" : L"Show");
        message.Text(stop ? (fr ? L"Arrêt demandé." : L"Stop requested.")
                          : (fr ? L"Fermez la Game Bar pour voir votre bureau." : L"Close Game Bar to see your desktop."));
    } catch (...) {
        message.Text(fr ? L"Ouvrez Scend depuis le menu Démarrer." : L"Open Scend from Start.");
    }
    button.IsEnabled(true);
}

struct WidgetApp : ApplicationT<WidgetApp> {
    XboxGameBarWidget widget{nullptr};
    void OnActivated(IActivatedEventArgs const& args) {
        auto protocol = args.try_as<IProtocolActivatedEventArgs>();
        if (!protocol || protocol.Uri().SchemeName() != L"ms-gamebarwidget") return;
        auto event = args.try_as<XboxGameBarWidgetActivatedEventArgs>();
        if (!event || !event.IsLaunchActivation()) return;

        auto window = Window::Current();
        Frame frame;
        window.Content(frame);
        widget = XboxGameBarWidget(event, window.CoreWindow(), frame);
        window.Closed([weak = get_weak()](auto&&, auto&&) {
            if (auto self = weak.get()) self->widget = nullptr;
        });
        auto langs = Windows::Globalization::ApplicationLanguages::Languages();
        bool fr = langs.Size() && std::wstring_view(langs.GetAt(0)).starts_with(L"fr");
        StackPanel root, heading;
        root.Background(brush(38,25,40));
        root.Padding({18,14,18,14});
        root.Spacing(10);
        heading.Orientation(Orientation::Horizontal);
        heading.Spacing(9);
        Image logo;
        logo.Width(30);
        logo.Height(30);
        logo.Source(Media::Imaging::BitmapImage(Windows::Foundation::Uri(L"ms-appx:///Assets/Small.png")));
        heading.Children().Append(logo);
        TextBlock title;
        title.Text(L"Scend");
        title.FontSize(20);
        title.Foreground(brush(255,244,234));
        heading.Children().Append(title);
        root.Children().Append(heading);
        TextBlock message;
        message.Text(fr ? L"Contrôlez l’assistant de bureau." : L"Control your desktop assistant.");
        message.TextWrapping(TextWrapping::Wrap);
        message.Foreground(brush(239,210,210));
        for (bool stop : {false,true}) {
            Button button;
            button.HorizontalAlignment(HorizontalAlignment::Stretch);
            button.CornerRadius({8,8,8,8});
            button.Height(40);
            button.Background(stop ? brush(78,52,68) : brush(255,151,92));
            button.Foreground(stop ? brush(255,244,234) : brush(38,25,40));
            button.Content(box_value(hstring(stop ? (fr ? L"Arrêter l’action" : L"Stop current action")
                                                  : (fr ? L"Afficher Scend" : L"Show Scend"))));
            button.Click([message,stop,fr](auto const& sender, auto const&) {
                request(sender.template as<Button>(), message, stop, fr);
            });
            root.Children().Append(button);
        }
        root.Children().Append(message);
        ScrollViewer scroll;
        scroll.Content(root);
        frame.Content(scroll);
        window.Activate();
    }
};

int __stdcall wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    init_apartment(apartment_type::single_threaded);
    Application::Start([](auto&&) { make<WidgetApp>(); });
    return 0;
}
